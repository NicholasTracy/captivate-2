import { app } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import {
  clampMcpPort,
  defaultMcpControlSettings,
  type McpControlSettings,
} from '../../../shared/mcpControl'

const FILE_NAME = 'mcp-control-settings.json'

function settingsPath(): string {
  return path.join(app.getPath('userData'), FILE_NAME)
}

export async function loadMcpControlSettings(): Promise<McpControlSettings> {
  try {
    const raw = await fs.readFile(settingsPath(), 'utf8')
    const parsed = JSON.parse(raw) as Partial<McpControlSettings>
    return {
      enabled: parsed.enabled === true,
      port: clampMcpPort(Number(parsed.port)),
    }
  } catch {
    return defaultMcpControlSettings()
  }
}

export async function saveMcpControlSettings(
  settings: McpControlSettings
): Promise<McpControlSettings> {
  const normalized: McpControlSettings = {
    enabled: settings.enabled === true,
    port: clampMcpPort(settings.port),
  }
  await fs.mkdir(path.dirname(settingsPath()), { recursive: true })
  await fs.writeFile(settingsPath(), JSON.stringify(normalized, null, 2), 'utf8')
  return normalized
}
