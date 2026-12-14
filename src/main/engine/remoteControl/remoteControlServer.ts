import http from 'http'
import fs from 'fs'
import path from 'path'
import os from 'os'
import { timingSafeEqual } from 'crypto'
import { app } from 'electron'
import { WebSocketServer, WebSocket } from 'ws'
import type { PayloadAction } from '@reduxjs/toolkit'
import type { CleanReduxState } from '../../../renderer/redux/store'
import type { RealtimeState } from '../../../renderer/redux/realtimeStore'
import type { DmxConnectionInfo, MidiConnections } from '../../../shared/connection'
import type { UserCommand } from '../../../shared/ipc_channels'
import {
  clampRemotePort,
  isRemoteDispatchAllowed,
  isRemoteUserCommandAllowed,
  REMOTE_CONTROL_LOCKOUT_MS,
  REMOTE_CONTROL_MAX_FAILED_ATTEMPTS,
  type RemoteClientMessage,
  type RemoteControlClientStatus,
  type RemoteControlRuntimeStatus,
  type RemoteControlSettings,
  type RemoteServerMessage,
} from '../../../shared/remoteControl'

export type RemoteControlBridge = {
  broadcastDispatch: (action: PayloadAction<unknown>) => void
  broadcastUserCommand: (command: UserCommand) => void
  getControlState: () => CleanReduxState | null
}

type Client = {
  socket: WebSocket
  authenticated: boolean
  address: string
  failedAttempts: number
}

type AuthFailureState = {
  count: number
  lockedUntil: number
  updatedAt: number
}

function clientAddress(req: http.IncomingMessage): string {
  const raw = req.socket.remoteAddress ?? 'unknown'
  return raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw
}

function pinsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    if (a.length > 0) timingSafeEqual(a, a)
    return false
  }
  return timingSafeEqual(a, b)
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

function listLanUrls(port: number): string[] {
  const urls: string[] = [`http://127.0.0.1:${port}`]
  const ifaces = os.networkInterfaces()
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      urls.push(`http://${entry.address}:${port}`)
    }
  }
  return [...new Set(urls)]
}

function resolveStaticRoot(): string {
  const devRoot = path.join(process.cwd(), 'release/app/dist/remote')
  if (!app.isPackaged) {
    return devRoot
  }
  // Packaged app: webpack remote build lives at dist/remote inside app.asar.
  return path.join(app.getAppPath(), 'dist', 'remote')
}

function safeStaticPath(root: string, urlPath: string): string | null {
  const rel = urlPath === '/' ? '/index.html' : urlPath.split('?')[0] ?? '/'
  const resolved = path.normalize(path.join(root, rel))
  if (!resolved.startsWith(path.normalize(root))) return null
  return resolved
}

export class RemoteControlServer {
  private httpServer: http.Server | null = null
  private wss: WebSocketServer | null = null
  private clients = new Set<Client>()
  private settings: RemoteControlSettings
  private bridge: RemoteControlBridge
  private staticRoot: string
  private lastError: string | undefined
  private lastTimeStateSentMs = 0
  private readonly timeStateMinIntervalMs = 33
  private authFailures = new Map<string, AuthFailureState>()

  constructor(settings: RemoteControlSettings, bridge: RemoteControlBridge) {
    this.settings = {
      ...settings,
      port: clampRemotePort(settings.port),
    }
    this.bridge = bridge
    this.staticRoot = resolveStaticRoot()
  }

  getStatus(): RemoteControlRuntimeStatus {
    return {
      running: this.httpServer !== null,
      enabled: this.settings.enabled,
      port: this.settings.port,
      pin: this.settings.pin,
      clientCount: [...this.clients].filter((c) => c.authenticated).length,
      urls: this.httpServer ? listLanUrls(this.settings.port) : [],
      lastError: this.lastError,
    }
  }

  updateSettings(settings: RemoteControlSettings): void {
    const pinChanged = settings.pin !== this.settings.pin
    this.settings = {
      ...settings,
      port: clampRemotePort(settings.port),
    }
    if (pinChanged) this.authFailures.clear()
  }

  private getClientStatus(): RemoteControlClientStatus {
    const status = this.getStatus()
    return {
      running: status.running,
      enabled: status.enabled,
      port: status.port,
      clientCount: status.clientCount,
      urls: status.urls,
      lastError: status.lastError,
    }
  }

  async start(): Promise<RemoteControlRuntimeStatus> {
    await this.stop()
    this.lastError = undefined
    const root = this.staticRoot
    if (!fs.existsSync(root)) {
      this.lastError = `Remote UI not built (${root}). Run npm run build:remote.`
      return this.getStatus()
    }

    const server = http.createServer((req, res) => {
      const urlPath = req.url ?? '/'
      const filePath = safeStaticPath(root, urlPath)
      if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        const indexPath = path.join(root, 'index.html')
        if (fs.existsSync(indexPath)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          fs.createReadStream(indexPath).pipe(res)
        } else {
          res.writeHead(404)
          res.end('Not found')
        }
        return
      }
      const ext = path.extname(filePath)
      res.writeHead(200, {
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
        'Cache-Control': 'no-cache',
      })
      fs.createReadStream(filePath).pipe(res)
    })

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.settings.port, '0.0.0.0', () => resolve())
    })

    const wss = new WebSocketServer({ server })
    wss.on('connection', (socket, req) => this.onConnection(socket, req))
    wss.on('error', (err) => {
      this.lastError = err instanceof Error ? err.message : String(err)
    })

    this.httpServer = server
    this.wss = wss
    this.broadcastStatus()
    return this.getStatus()
  }

  async stop(): Promise<void> {
    for (const client of [...this.clients]) {
      try {
        client.socket.close()
      } catch {
        /* ignore */
      }
    }
    this.clients.clear()
    this.authFailures.clear()
    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss?.close(() => resolve())
      })
      this.wss = null
    }
    if (this.httpServer) {
      await new Promise<void>((resolve, reject) => {
        this.httpServer?.close((err) => (err ? reject(err) : resolve()))
      })
      this.httpServer = null
    }
  }

  broadcastControlState(state: CleanReduxState): void {
    this.sendToAuthenticated({ type: 'control_state', state })
  }

  broadcastTimeState(state: RealtimeState): void {
    const now = Date.now()
    if (now - this.lastTimeStateSentMs < this.timeStateMinIntervalMs) return
    this.lastTimeStateSentMs = now
    this.sendToAuthenticated({ type: 'time_state', state })
  }

  broadcastDmxConnection(payload: DmxConnectionInfo): void {
    this.sendToAuthenticated({ type: 'dmx_connection_update', payload })
  }

  broadcastMidiConnection(payload: MidiConnections): void {
    this.sendToAuthenticated({ type: 'midi_connection_update', payload })
  }

  broadcastDispatch(action: PayloadAction<unknown>): void {
    this.sendToAuthenticated({ type: 'dispatch', action })
  }

  private onConnection(socket: WebSocket, req: http.IncomingMessage): void {
    const client: Client = {
      socket,
      authenticated: false,
      address: clientAddress(req),
      failedAttempts: 0,
    }
    this.clients.add(client)
    socket.on('message', (data) => {
      try {
        const text = typeof data === 'string' ? data : data.toString('utf8')
        const msg = JSON.parse(text) as RemoteClientMessage
        this.onClientMessage(client, msg)
      } catch {
        socket.close(1003, 'Invalid message')
      }
    })
    socket.on('close', () => {
      this.clients.delete(client)
      this.broadcastStatus()
    })
    this.send(client, { type: 'status', status: this.getClientStatus() })
  }

  private rejectAuth(client: Client, message: string, close: boolean): void {
    this.send(client, { type: 'auth_fail', message })
    if (close) {
      try {
        client.socket.close(1008, message)
      } catch {
        /* ignore */
      }
    }
  }

  private isAddressLocked(address: string, now: number): boolean {
    const state = this.authFailures.get(address)
    if (!state) return false
    if (state.lockedUntil > now) return true
    if (state.lockedUntil > 0) {
      state.count = 0
      state.lockedUntil = 0
    }
    return false
  }

  private recordAuthFailure(address: string, now: number): boolean {
    this.pruneAuthFailures(now)
    let state = this.authFailures.get(address)
    if (!state) {
      state = { count: 0, lockedUntil: 0, updatedAt: now }
      this.authFailures.set(address, state)
    } else if (state.lockedUntil > 0 && state.lockedUntil <= now) {
      state.count = 0
      state.lockedUntil = 0
    }
    state.count += 1
    state.updatedAt = now
    if (state.count >= REMOTE_CONTROL_MAX_FAILED_ATTEMPTS) {
      state.lockedUntil = now + REMOTE_CONTROL_LOCKOUT_MS
      return true
    }
    return false
  }

  private pruneAuthFailures(now: number): void {
    if (this.authFailures.size < 256) return
    for (const [address, state] of this.authFailures) {
      const lockExpired = state.lockedUntil > 0 && state.lockedUntil <= now
      const stale =
        state.lockedUntil === 0 &&
        now - state.updatedAt > REMOTE_CONTROL_LOCKOUT_MS
      if (lockExpired || stale) this.authFailures.delete(address)
    }
  }

  private onClientMessage(client: Client, msg: RemoteClientMessage): void {
    if (!client.authenticated) {
      if (msg.type !== 'auth') {
        this.send(client, { type: 'auth_fail', message: 'Authenticate first.' })
        return
      }
      const now = Date.now()
      if (
        this.isAddressLocked(client.address, now) ||
        client.failedAttempts >= REMOTE_CONTROL_MAX_FAILED_ATTEMPTS
      ) {
        this.rejectAuth(
          client,
          'Too many failed PIN attempts. Try again later.',
          true
        )
        return
      }
      const provided = typeof msg.pin === 'string' ? msg.pin : ''
      if (!pinsMatch(provided, this.settings.pin)) {
        client.failedAttempts += 1
        const locked = this.recordAuthFailure(client.address, now)
        const exhausted =
          locked || client.failedAttempts >= REMOTE_CONTROL_MAX_FAILED_ATTEMPTS
        this.rejectAuth(
          client,
          exhausted
            ? 'Too many failed PIN attempts. Try again later.'
            : 'Invalid PIN.',
          exhausted
        )
        return
      }
      this.authFailures.delete(client.address)
      client.failedAttempts = 0
      client.authenticated = true
      this.send(client, { type: 'auth_ok' })
      const snapshot = this.bridge.getControlState()
      if (snapshot) {
        this.send(client, { type: 'control_state', state: snapshot })
      }
      // Push updated client count to this peer and refresh host UI listeners.
      this.send(client, { type: 'status', status: this.getClientStatus() })
      this.broadcastStatus()
      return
    }

    switch (msg.type) {
      case 'ping':
        this.send(client, { type: 'pong' })
        break
      case 'dispatch':
        if (isRemoteDispatchAllowed(msg.action)) {
          this.bridge.broadcastDispatch(msg.action as PayloadAction<unknown>)
        }
        break
      case 'user_command':
        if (isRemoteUserCommandAllowed(msg.command)) {
          this.bridge.broadcastUserCommand(msg.command)
        }
        break
      default:
        break
    }
  }

  private send(client: Client, message: RemoteServerMessage): void {
    if (client.socket.readyState !== WebSocket.OPEN) return
    try {
      client.socket.send(JSON.stringify(message))
    } catch {
      /* ignore */
    }
  }

  private sendToAuthenticated(message: RemoteServerMessage): void {
    for (const client of this.clients) {
      if (!client.authenticated) continue
      this.send(client, message)
    }
  }

  private broadcastStatus(): void {
    const status = this.getClientStatus()
    for (const client of this.clients) {
      this.send(client, { type: 'status', status })
    }
  }
}
