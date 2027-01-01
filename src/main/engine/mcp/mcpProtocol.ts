import {
  MCP_PROTOCOL_VERSION,
  negotiateMcpProtocolVersion,
} from '../../../shared/mcpControl'
import {
  executeMcpTool,
  MCP_TOOLS,
  type McpShowBridge,
} from './mcpTools'
import { MCP_RIG_TOOLS } from './mcpRigTools'

export type JsonRpcId = string | number | null

export type JsonRpcRequest = {
  jsonrpc?: unknown
  id?: JsonRpcId
  method?: unknown
  params?: unknown
}

export type JsonRpcResponse = {
  jsonrpc: '2.0'
  id: JsonRpcId
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export type McpSession = {
  id: string
  initialized: boolean
  protocolVersion: string
}

const SERVER_INFO = {
  name: 'captivate-2',
  version: '1.3.x',
}

function isNotification(msg: JsonRpcRequest): boolean {
  return msg.id === undefined
}

function rpcError(
  id: JsonRpcId,
  code: number,
  message: string
): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result }
}

export function parseJsonRpc(body: string): JsonRpcRequest | null {
  try {
    const parsed = JSON.parse(body) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    return parsed as JsonRpcRequest
  } catch {
    return null
  }
}

export async function handleMcpMessage(
  session: McpSession | null,
  msg: JsonRpcRequest,
  bridge: McpShowBridge,
  appVersion: string
): Promise<{
  session: McpSession | null
  response: JsonRpcResponse | null
  httpStatus: number
  createdSession: boolean
}> {
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return {
      session,
      response: rpcError(msg.id ?? null, -32600, 'Invalid Request'),
      httpStatus: 400,
      createdSession: false,
    }
  }

  if (msg.method === 'initialize') {
    const params =
      msg.params && typeof msg.params === 'object'
        ? (msg.params as { protocolVersion?: unknown })
        : {}
    const protocolVersion = negotiateMcpProtocolVersion(params.protocolVersion)
    const nextSession: McpSession = {
      id: session?.id ?? '',
      initialized: false,
      protocolVersion,
    }
    return {
      session: nextSession,
      response: rpcResult(msg.id ?? null, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { ...SERVER_INFO, version: appVersion || SERVER_INFO.version },
        instructions:
          'Captivate 2 show and rig control. Authenticate with the show PIN. Tools drive live scenes, one-shots, performance, mixer, blackout, and transport, and can patch fixtures, universes, and stage settings.',
      }),
      httpStatus: 200,
      createdSession: true,
    }
  }

  if (!session) {
    return {
      session,
      response: rpcError(msg.id ?? null, -32000, 'Initialize first.'),
      httpStatus: 400,
      createdSession: false,
    }
  }

  if (msg.method === 'notifications/initialized') {
    session.initialized = true
    return {
      session,
      response: null,
      httpStatus: 202,
      createdSession: false,
    }
  }

  if (isNotification(msg)) {
    return {
      session,
      response: null,
      httpStatus: 202,
      createdSession: false,
    }
  }

  if (msg.method === 'ping') {
    return {
      session,
      response: rpcResult(msg.id ?? null, {}),
      httpStatus: 200,
      createdSession: false,
    }
  }

  if (msg.method === 'tools/list') {
    return {
      session,
      response: rpcResult(msg.id ?? null, { tools: [...MCP_TOOLS, ...MCP_RIG_TOOLS] }),
      httpStatus: 200,
      createdSession: false,
    }
  }

  if (msg.method === 'tools/call') {
    const params =
      msg.params && typeof msg.params === 'object'
        ? (msg.params as { name?: unknown; arguments?: unknown })
        : {}
    if (typeof params.name !== 'string' || params.name.length === 0) {
      return {
        session,
        response: rpcError(msg.id ?? null, -32602, 'Tool name is required.'),
        httpStatus: 200,
        createdSession: false,
      }
    }
    const result = await executeMcpTool(bridge, params.name, params.arguments)
    return {
      session,
      response: rpcResult(msg.id ?? null, result),
      httpStatus: 200,
      createdSession: false,
    }
  }

  return {
    session,
    response: rpcError(
      msg.id ?? null,
      -32601,
      `Method not found: ${msg.method}`
    ),
    httpStatus: 200,
    createdSession: false,
  }
}

export function defaultProtocolVersion(): string {
  return MCP_PROTOCOL_VERSION
}
