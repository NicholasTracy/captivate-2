export const MCP_CONTROL_DEFAULT_PORT = 8766
export const MCP_CONTROL_MIN_PORT = 1024
export const MCP_CONTROL_MAX_PORT = 65535
export const MCP_CONTROL_BIND_HOST = '127.0.0.1'
export const MCP_CONTROL_PATH = '/mcp'
export const MCP_PROTOCOL_VERSION = '2025-06-18'

/** Failed PIN guesses allowed from one address before a temporary lockout. */
export const MCP_CONTROL_MAX_FAILED_ATTEMPTS = 5

/** How long an address stays locked out after too many failed PIN guesses. */
export const MCP_CONTROL_LOCKOUT_MS = 60_000

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const

export type McpControlSettings = {
  enabled: boolean
  port: number
}

export type McpControlRuntimeStatus = {
  running: boolean
  enabled: boolean
  port: number
  bindHost: string
  url: string | null
  clientCount: number
  lastError?: string
}

export function defaultMcpControlSettings(): McpControlSettings {
  return {
    enabled: false,
    port: MCP_CONTROL_DEFAULT_PORT,
  }
}

export function clampMcpPort(port: number): number {
  if (!Number.isFinite(port)) return MCP_CONTROL_DEFAULT_PORT
  return Math.min(
    MCP_CONTROL_MAX_PORT,
    Math.max(MCP_CONTROL_MIN_PORT, Math.round(port))
  )
}

export function mcpControlUrl(port: number): string {
  return `http://${MCP_CONTROL_BIND_HOST}:${clampMcpPort(port)}${MCP_CONTROL_PATH}`
}

export function negotiateMcpProtocolVersion(requested: unknown): string {
  if (
    typeof requested === 'string' &&
    (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested
  }
  return MCP_PROTOCOL_VERSION
}
