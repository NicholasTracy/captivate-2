import { app } from 'electron'
import type { PayloadAction } from '@reduxjs/toolkit'
import type { CleanReduxState } from '../../../renderer/redux/store'
import type { RealtimeState } from '../../../renderer/redux/realtimeStore'
import type { UserCommand } from '../../../shared/ipc_channels'
import {
  defaultMcpControlSettings,
  type McpControlRuntimeStatus,
  type McpControlSettings,
} from '../../../shared/mcpControl'
import { getRemoteControlSettings } from '../remoteControl/remoteControlManager'
import {
  loadMcpControlSettings,
  saveMcpControlSettings,
} from './mcpSettingsStore'
import { McpHttpServer } from './mcpHttpServer'
import type { McpShowBridge } from './mcpTools'

export type McpIpcBridge = {
  dispatch: (action: PayloadAction<unknown>) => void
  userCommand: (command: UserCommand) => void
  getControlState: () => CleanReduxState | null
  getRealtimeState: () => RealtimeState | null
}

let server: McpHttpServer | null = null
let settings: McpControlSettings = defaultMcpControlSettings()
let ipcBridge: McpIpcBridge | null = null

function createShowBridge(): McpShowBridge {
  return {
    getControlState: () => ipcBridge?.getControlState() ?? null,
    getRealtimeState: () => ipcBridge?.getRealtimeState() ?? null,
    dispatch: (action) => {
      ipcBridge?.dispatch(action)
    },
    userCommand: (command) => {
      ipcBridge?.userCommand(command)
    },
  }
}

export function setMcpControlIpcBridge(bridge: McpIpcBridge): void {
  ipcBridge = bridge
}

export async function initMcpControlManager(): Promise<McpControlSettings> {
  settings = await loadMcpControlSettings()
  if (settings.enabled) {
    await applyMcpControlSettings(settings)
  }
  return settings
}

export function getMcpControlSettings(): McpControlSettings {
  return { ...settings }
}

export function getMcpControlStatus(): McpControlRuntimeStatus {
  if (server) return server.getStatus()
  return {
    running: false,
    enabled: settings.enabled,
    port: settings.port,
    bindHost: '127.0.0.1',
    url: null,
    clientCount: 0,
  }
}

export async function applyMcpControlSettings(
  next: McpControlSettings
): Promise<McpControlRuntimeStatus> {
  settings = await saveMcpControlSettings(next)
  if (!settings.enabled) {
    await stopMcpControlServer()
    server = null
    return getMcpControlStatus()
  }
  if (!server) {
    server = new McpHttpServer({
      settings,
      getPin: () => getRemoteControlSettings().pin,
      getAppVersion: () => app.getVersion(),
      bridge: createShowBridge(),
    })
  } else {
    server.updateSettings(settings)
  }
  return server.start()
}

export async function stopMcpControlServer(): Promise<void> {
  if (server) {
    await server.stop()
  }
}

export function notifyMcpPinChanged(): void {
  server?.clearAuthState()
}

export async function shutdownMcpControl(): Promise<void> {
  await stopMcpControlServer()
  server = null
}
