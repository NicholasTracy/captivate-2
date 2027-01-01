import http from 'http'
import { randomUUID } from 'crypto'
import {
  MCP_CONTROL_BIND_HOST,
  MCP_CONTROL_PATH,
  clampMcpPort,
  mcpControlUrl,
  type McpControlRuntimeStatus,
  type McpControlSettings,
} from '../../../shared/mcpControl'
import {
  clientAddress,
  extractPresentedPin,
  isAddressLocked,
  originAllowed,
  pinsMatch,
  recordAuthFailure,
  type AuthFailureState,
} from './mcpAuth'
import {
  handleMcpMessage,
  parseJsonRpc,
  type McpSession,
} from './mcpProtocol'
import type { McpShowBridge } from './mcpTools'

const MAX_BODY_BYTES = 1_000_000

export type McpHttpServerOptions = {
  settings: McpControlSettings
  getPin: () => string
  getAppVersion: () => string
  bridge: McpShowBridge
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>
): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
    ...extraHeaders,
  })
  res.end(text)
}

export class McpHttpServer {
  private httpServer: http.Server | null = null
  private settings: McpControlSettings
  private getPin: () => string
  private getAppVersion: () => string
  private bridge: McpShowBridge
  private lastError: string | undefined
  private sessions = new Map<string, McpSession>()
  private authFailures = new Map<string, AuthFailureState>()

  constructor(options: McpHttpServerOptions) {
    this.settings = {
      ...options.settings,
      port: clampMcpPort(options.settings.port),
    }
    this.getPin = options.getPin
    this.getAppVersion = options.getAppVersion
    this.bridge = options.bridge
  }

  getStatus(): McpControlRuntimeStatus {
    return {
      running: this.httpServer !== null,
      enabled: this.settings.enabled,
      port: this.settings.port,
      bindHost: MCP_CONTROL_BIND_HOST,
      url: this.httpServer ? mcpControlUrl(this.settings.port) : null,
      clientCount: this.sessions.size,
      lastError: this.lastError,
    }
  }

  updateSettings(settings: McpControlSettings): void {
    this.settings = {
      ...settings,
      port: clampMcpPort(settings.port),
    }
  }

  clearAuthState(): void {
    this.authFailures.clear()
    this.sessions.clear()
  }

  async start(): Promise<McpControlRuntimeStatus> {
    await this.stop()
    this.lastError = undefined
    const server = http.createServer((req, res) => {
      void this.onRequest(req, res)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(this.settings.port, MCP_CONTROL_BIND_HOST, () => resolve())
      })
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err)
      try {
        server.close()
      } catch {
        /* ignore */
      }
      return this.getStatus()
    }
    this.httpServer = server
    return this.getStatus()
  }

  async stop(): Promise<void> {
    this.sessions.clear()
    this.authFailures.clear()
    if (!this.httpServer) return
    const server = this.httpServer
    this.httpServer = null
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
  }

  private reject(
    res: http.ServerResponse,
    status: number,
    message: string
  ): void {
    sendJson(res, status, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message },
    })
  }

  private async onRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    if (!originAllowed(origin)) {
      this.reject(res, 403, 'Origin is not allowed.')
      return
    }

    const urlPath = (req.url ?? '/').split('?')[0] ?? '/'
    if (urlPath !== MCP_CONTROL_PATH && urlPath !== '/') {
      this.reject(res, 404, 'Not found.')
      return
    }

    const address = clientAddress(req)
    const now = Date.now()
    if (isAddressLocked(this.authFailures, address, now)) {
      this.reject(res, 429, 'Too many failed PIN attempts. Try again later.')
      return
    }

    const provided = extractPresentedPin(req)
    if (!pinsMatch(provided, this.getPin())) {
      const locked = recordAuthFailure(this.authFailures, address, now)
      this.reject(
        res,
        locked ? 429 : 401,
        locked
          ? 'Too many failed PIN attempts. Try again later.'
          : 'Invalid PIN.'
      )
      return
    }
    this.authFailures.delete(address)

    if (req.method === 'GET') {
      res.writeHead(405, { Allow: 'POST, DELETE' })
      res.end()
      return
    }

    if (req.method === 'DELETE') {
      const sessionId = req.headers['mcp-session-id']
      if (typeof sessionId === 'string') this.sessions.delete(sessionId)
      res.writeHead(204)
      res.end()
      return
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST, DELETE' })
      res.end()
      return
    }

    let body: string
    try {
      body = await readBody(req)
    } catch {
      this.reject(res, 413, 'Request too large.')
      return
    }

    const msg = parseJsonRpc(body)
    if (!msg) {
      this.reject(res, 400, 'Invalid JSON-RPC body.')
      return
    }

    const sessionHeader = req.headers['mcp-session-id']
    const sessionId =
      typeof sessionHeader === 'string' && sessionHeader.length > 0
        ? sessionHeader
        : null

    let session: McpSession | null = null
    if (msg.method !== 'initialize') {
      if (!sessionId || !this.sessions.has(sessionId)) {
        this.reject(res, sessionId ? 404 : 400, 'MCP session required.')
        return
      }
      session = this.sessions.get(sessionId) ?? null
    }

    const handled = await handleMcpMessage(
      session,
      msg,
      this.bridge,
      this.getAppVersion()
    )

    const extraHeaders: Record<string, string> = {}
    if (handled.createdSession && handled.session) {
      const id = randomUUID()
      handled.session.id = id
      this.sessions.set(id, handled.session)
      extraHeaders['Mcp-Session-Id'] = id
    } else if (handled.session) {
      this.sessions.set(handled.session.id, handled.session)
    }

    if (handled.response === null) {
      res.writeHead(handled.httpStatus, extraHeaders)
      res.end()
      return
    }

    sendJson(res, handled.httpStatus, handled.response, extraHeaders)
  }
}
