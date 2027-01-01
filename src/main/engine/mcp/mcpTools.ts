import type { PayloadAction } from '@reduxjs/toolkit'
import type { CleanReduxState } from '../../../renderer/redux/store'
import type { RealtimeState } from '../../../renderer/redux/realtimeStore'
import type { UserCommand } from '../../../shared/ipc_channels'
import type { SceneType } from '../../../shared/Scenes'
import {
  buttonMidiActionTypes,
  type MidiAction,
} from '../../../renderer/redux/deviceState'
import { getActivePerformanceRoutes } from '../../../renderer/redux/performanceRouteApply'
import { getGroupIntensityLevel } from '../../../shared/groupIntensity'
import { DMX_MAX_UNIVERSES, DMX_NUM_CHANNELS } from '../../../shared/dmxFixtures'
import { executeMcpRigTool, isMcpRigTool } from './mcpRigTools'

export type McpShowBridge = {
  getControlState: () => CleanReduxState | null
  getRealtimeState: () => RealtimeState | null
  dispatch: (action: PayloadAction<unknown>) => void
  userCommand: (command: UserCommand) => void
}

export type McpToolDefinition = {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
    additionalProperties?: boolean
  }
}

export type McpToolResult = {
  content: { type: 'text'; text: string }[]
  isError?: boolean
}

const WAIT_MS = 450
const POLL_MS = 25

function textResult(value: unknown, isError = false): McpToolResult {
  return {
    content: [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
    isError,
  }
}

function errorResult(message: string): McpToolResult {
  return textResult(message, true)
}

function asRecord(args: unknown): Record<string, unknown> {
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    return args as Record<string, unknown>
  }
  return {}
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const n = Number(value)
    if (Number.isFinite(n)) return n
  }
  return null
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 1 || value === '1') return true
  if (value === 'false' || value === 0 || value === '0') return false
  return null
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function parseSceneType(value: unknown): SceneType {
  return value === 'visual' ? 'visual' : 'light'
}

function requireState(bridge: McpShowBridge): CleanReduxState | null {
  return bridge.getControlState()
}

async function waitFor(
  bridge: McpShowBridge,
  predicate: (state: CleanReduxState) => boolean
): Promise<CleanReduxState | null> {
  const deadline = Date.now() + WAIT_MS
  let latest = bridge.getControlState()
  while (Date.now() < deadline) {
    latest = bridge.getControlState()
    if (latest && predicate(latest)) return latest
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  latest = bridge.getControlState() ?? latest
  return latest && predicate(latest) ? latest : null
}

function unchangedResult(): McpToolResult {
  return errorResult('The show did not apply that change.')
}

function sceneList(state: CleanReduxState, sceneType: SceneType) {
  const scenes = state.control[sceneType]
  return scenes.ids.map((id, index) => {
    const scene = scenes.byId[id]
    return {
      index,
      id,
      name: scene?.name ?? id,
      active: scenes.active === id,
      autoEnabled: scene?.autoEnabled === true,
      epicness: scene?.epicness ?? 0,
    }
  })
}

function findSceneIndex(
  state: CleanReduxState,
  sceneType: SceneType,
  args: Record<string, unknown>
): number | null {
  const scenes = state.control[sceneType]
  const index = asNumber(args.index)
  if (index !== null) {
    const rounded = Math.round(index)
    if (rounded >= 0 && rounded < scenes.ids.length) return rounded
    return null
  }
  const name = asString(args.name) ?? asString(args.id)
  if (!name) return null
  const byId = scenes.ids.indexOf(name)
  if (byId >= 0) return byId
  const lower = name.toLowerCase()
  return scenes.ids.findIndex((id) => {
    const sceneName = scenes.byId[id]?.name
    return typeof sceneName === 'string' && sceneName.toLowerCase() === lower
  })
}

function findOneShotId(
  state: CleanReduxState,
  args: Record<string, unknown>
): string | null {
  const id = asString(args.id) ?? asString(args.oneShotId)
  if (id && state.control.oneShots.byId[id]) return id
  const name = asString(args.name)
  if (!name) return id
  const lower = name.toLowerCase()
  const match = state.control.oneShots.ids.find((shotId) => {
    const shot = state.control.oneShots.byId[shotId]
    return shotId === name || shot?.name.toLowerCase() === lower
  })
  return match ?? null
}

function findPerformanceId(
  state: CleanReduxState,
  args: Record<string, unknown>
): string | null {
  const id = asString(args.id) ?? asString(args.controlId)
  if (id && state.control.performance.controls[id]) return id
  const label = asString(args.label) ?? asString(args.name)
  if (!label) return id
  const lower = label.toLowerCase()
  return (
    state.control.performance.order.find((controlId) => {
      const control = state.control.performance.controls[controlId]
      return (
        controlId === label ||
        (typeof control?.label === 'string' &&
          control.label.toLowerCase() === lower)
      )
    }) ?? null
  )
}

function mapPerformanceValueToBpm(value: number): number {
  return 60 + clamp01(value) * 120
}

function snapshotStatus(
  state: CleanReduxState,
  realtime: RealtimeState | null
) {
  const light = state.control.light
  const visual = state.control.visual
  const lightIndex = light.ids.indexOf(light.active)
  const visualIndex = visual.ids.indexOf(visual.active)
  const universe = state.mixer.activeUniverse
  const overwrites = state.mixer.overwritesByUniverse[universe] ?? []
  let overwriteCount = 0
  for (const value of overwrites) {
    if (typeof value === 'number' && Number.isFinite(value)) overwriteCount += 1
  }
  return {
    blackout: state.gui.blackout === true,
    master: state.control.master,
    bpm: realtime?.time.bpm ?? null,
    playing: realtime?.time.isPlaying === true,
    beats: realtime?.time.beats ?? null,
    phase: realtime?.time.phase ?? null,
    lightScene: {
      index: lightIndex,
      id: light.active,
      name: light.byId[light.active]?.name ?? null,
      autoEnabled: light.auto.enabled === true,
    },
    visualScene: {
      index: visualIndex,
      id: visual.active,
      name: visual.byId[visual.active]?.name ?? null,
      autoEnabled: visual.auto.enabled === true,
    },
    oneShotsPlaying: state.control.oneShots.playing.map((play) => ({
      id: play.id,
      name: state.control.oneShots.byId[play.id]?.name ?? play.id,
      startBeat: play.startBeat,
    })),
    groupIntensity: state.control.groupIntensity,
    mixer: {
      activeUniverse: universe,
      overwriteCount,
    },
    dmx: {
      connected: state.gui.dmx.connected,
      availableCount: state.gui.dmx.available.length,
    },
    audio: realtime
      ? {
          energy: realtime.audio.energyLevel,
          level: realtime.audio.inputLevel,
          beat: realtime.audio.beatPulse,
          bpm: realtime.audio.detectedBpm,
        }
      : null,
  }
}

function applyButtonRoute(
  bridge: McpShowBridge,
  state: CleanReduxState,
  realtime: RealtimeState | null,
  action: MidiAction
): void {
  if (action.type === 'setActiveSceneIndex') {
    bridge.dispatch({
      type: 'scenes/setActiveSceneIndex',
      payload: { sceneType: action.sceneType, val: action.index },
    })
  } else if (action.type === 'tapTempo') {
    bridge.userCommand({ type: 'TapTempo' })
  } else if (action.type === 'toggleAutoScene') {
    bridge.dispatch({
      type: 'scenes/setAutoSceneEnabled',
      payload: {
        sceneType: action.sceneType,
        val: !state.control[action.sceneType].auto.enabled,
      },
    })
  } else if (action.type === 'toggleBlackout') {
    bridge.dispatch({
      type: 'gui/setBlackout',
      payload: !state.gui.blackout,
    })
  } else if (action.type === 'triggerAtmosFixture') {
    bridge.dispatch({
      type: 'gui/fireAtmosManualTrigger',
      payload: action.fixtureId,
    })
  } else if (action.type === 'fireOneShot') {
    bridge.dispatch({
      type: 'scenes/triggerOneShot',
      payload: {
        id: action.oneShotId,
        startBeat: realtime?.time.beats ?? 0,
      },
    })
  } else if (action.type === 'firePerformancePad') {
    bridge.dispatch({
      type: 'scenes/firePerformancePad',
      payload: action.controlId,
    })
  }
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_status',
    description:
      'Read live show status: blackout, master, tempo, active scenes, one-shots, mixer, DMX, and audio.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_scenes',
    description: 'List light and/or visual scenes with index, name, and which is active.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneType: {
          type: 'string',
          enum: ['light', 'visual'],
          description: 'Omit to list both light and visual scenes.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'select_scene',
    description: 'Select a light or visual scene by index, id, or name.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneType: { type: 'string', enum: ['light', 'visual'] },
        index: { type: 'number', description: 'Zero-based scene index.' },
        name: { type: 'string' },
        id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_one_shots',
    description: 'List one-shot programs and which are currently playing.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'fire_one_shot',
    description: 'Fire a one-shot by id or name for its beat length.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_performance_controls',
    description: 'List Performance bank pads and sliders with live 0..1 values.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_performance_value',
    description:
      'Set a Performance slider or pad value (0..1) and apply the active scene routes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        label: { type: 'string' },
        value: { type: 'number', description: 'Normalized 0..1 value.' },
      },
      required: ['value'],
      additionalProperties: false,
    },
  },
  {
    name: 'fire_performance_pad',
    description: 'Fire a Performance pad, including button routes on the active scene.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        label: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_blackout',
    description: 'Enable or disable blackout.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
      },
      required: ['enabled'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_master',
    description: 'Set the master intensity (0..1).',
    inputSchema: {
      type: 'object',
      properties: {
        value: { type: 'number' },
      },
      required: ['value'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_group_intensity',
    description: 'Set a named fixture-group intensity (0..1).',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string' },
        value: { type: 'number' },
      },
      required: ['group', 'value'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_base_param',
    description:
      'Set a base parameter on the active light scene split, same as a live MIDI/OSC slider.',
    inputSchema: {
      type: 'object',
      properties: {
        paramKey: { type: 'string' },
        value: { type: 'number' },
        splitIndex: { type: 'number' },
      },
      required: ['paramKey', 'value'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_mixer',
    description:
      'Read mixer overwrites for a universe. Values are 0..1; omitted channels follow the scene.',
    inputSchema: {
      type: 'object',
      properties: {
        universe: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_mixer_channel',
    description:
      'Overwrite one DMX mixer channel. channel is 1..512; value is 0..1.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'number', description: '1-based DMX channel.' },
        value: { type: 'number' },
        universe: { type: 'number' },
      },
      required: ['channel', 'value'],
      additionalProperties: false,
    },
  },
  {
    name: 'clear_mixer_overwrites',
    description: 'Clear mixer overwrites on a universe (defaults to the active universe).',
    inputSchema: {
      type: 'object',
      properties: {
        universe: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_bpm',
    description: 'Set master BPM.',
    inputSchema: {
      type: 'object',
      properties: {
        bpm: { type: 'number' },
      },
      required: ['bpm'],
      additionalProperties: false,
    },
  },
  {
    name: 'tap_tempo',
    description: 'Send a tap-tempo pulse.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_playing',
    description: 'Start or stop the transport.',
    inputSchema: {
      type: 'object',
      properties: {
        playing: { type: 'boolean' },
      },
      required: ['playing'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_auto_scene',
    description: 'Enable or disable auto scene changes for light or visual scenes.',
    inputSchema: {
      type: 'object',
      properties: {
        sceneType: { type: 'string', enum: ['light', 'visual'] },
        enabled: { type: 'boolean' },
      },
      required: ['enabled'],
      additionalProperties: false,
    },
  },
]

export async function executeMcpTool(
  bridge: McpShowBridge,
  name: string,
  rawArgs: unknown
): Promise<McpToolResult> {
  const args = asRecord(rawArgs)
  const state = requireState(bridge)
  if (!state) {
    return errorResult('Show is not ready. Open Captivate and load a project.')
  }
  const realtime = bridge.getRealtimeState()

  switch (name) {
    case 'get_status':
      return textResult(snapshotStatus(state, realtime))

    case 'list_scenes': {
      const sceneType = args.sceneType
      if (sceneType === 'light' || sceneType === 'visual') {
        return textResult({ sceneType, scenes: sceneList(state, sceneType) })
      }
      return textResult({
        light: sceneList(state, 'light'),
        visual: sceneList(state, 'visual'),
      })
    }

    case 'select_scene': {
      const sceneType = parseSceneType(args.sceneType)
      const index = findSceneIndex(state, sceneType, args)
      if (index === null || index < 0) {
        return errorResult('Scene not found. Pass index, id, or name.')
      }
      bridge.dispatch({
        type: 'scenes/setActiveSceneIndex',
        payload: { sceneType, val: index },
      })
      const next = await waitFor(
        bridge,
        (s) => s.control[sceneType].active === s.control[sceneType].ids[index]
      )
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'list_one_shots':
      return textResult({
        oneShots: state.control.oneShots.ids.map((id) => {
          const shot = state.control.oneShots.byId[id]
          return {
            id,
            name: shot?.name ?? id,
            beats: shot?.beats ?? 0,
            playing: state.control.oneShots.playing.some((play) => play.id === id),
          }
        }),
      })

    case 'fire_one_shot': {
      const id = findOneShotId(state, args)
      if (!id) return errorResult('One-shot not found. Pass id or name.')
      const startBeat = realtime?.time.beats ?? 0
      bridge.dispatch({
        type: 'scenes/triggerOneShot',
        payload: { id, startBeat },
      })
      const next = await waitFor(bridge, (s) =>
        s.control.oneShots.playing.some((play) => play.id === id)
      )
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'list_performance_controls':
      return textResult({
        controls: state.control.performance.order.map((id) => {
          const control = state.control.performance.controls[id]
          return {
            id,
            kind: control?.kind ?? 'slider',
            label: control?.label ?? id,
            value: control?.value ?? 0,
          }
        }),
      })

    case 'set_performance_value': {
      const id = findPerformanceId(state, args)
      const value = asNumber(args.value)
      if (!id) return errorResult('Performance control not found. Pass id or label.')
      if (value === null) return errorResult('value must be a number from 0 to 1.')
      const nextValue = clamp01(value)
      bridge.dispatch({
        type: 'scenes/setPerformanceControlValue',
        payload: { id, value: nextValue },
      })
      const routes = getActivePerformanceRoutes(state.control, id)
      if (routes.some((route) => route.type === 'setBpm')) {
        bridge.userCommand({
          type: 'SetBPM',
          bpm: mapPerformanceValueToBpm(nextValue),
        })
      }
      const next = await waitFor(
        bridge,
        (s) => s.control.performance.controls[id]?.value === nextValue
      )
      if (!next) return unchangedResult()
      return textResult({
        id,
        value: next.control.performance.controls[id]?.value ?? nextValue,
        status: snapshotStatus(next, bridge.getRealtimeState()),
      })
    }

    case 'fire_performance_pad': {
      const id = findPerformanceId(state, args)
      if (!id) return errorResult('Performance control not found. Pass id or label.')
      const control = state.control.performance.controls[id]
      if (!control || control.kind !== 'pad') {
        return errorResult('That control is not a pad.')
      }
      bridge.dispatch({
        type: 'scenes/firePerformancePad',
        payload: id,
      })
      const routes = getActivePerformanceRoutes(state.control, id)
      for (const route of routes) {
        if (route.type === 'setBpm') {
          bridge.userCommand({
            type: 'SetBPM',
            bpm: mapPerformanceValueToBpm(1),
          })
        } else if (buttonMidiActionTypes.has(route.type)) {
          applyButtonRoute(bridge, state, realtime, route)
        }
      }
      const next = await waitFor(
        bridge,
        (s) => (s.control.performance.controls[id]?.value ?? 0) >= 1
      )
      if (!next) return unchangedResult()
      setTimeout(() => {
        bridge.dispatch({
          type: 'scenes/setPerformanceControlValue',
          payload: { id, value: 0, applyRoutes: false },
        })
      }, 120)
      return textResult({
        id,
        fired: true,
        status: snapshotStatus(next, bridge.getRealtimeState()),
      })
    }

    case 'set_blackout': {
      const enabled = asBoolean(args.enabled)
      if (enabled === null) return errorResult('enabled must be true or false.')
      bridge.dispatch({ type: 'gui/setBlackout', payload: enabled })
      const next = await waitFor(bridge, (s) => s.gui.blackout === enabled)
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'set_master': {
      const value = asNumber(args.value)
      if (value === null) return errorResult('value must be a number from 0 to 1.')
      const nextValue = clamp01(value)
      bridge.dispatch({ type: 'scenes/setMaster', payload: nextValue })
      const next = await waitFor(
        bridge,
        (s) => Math.abs(s.control.master - nextValue) < 1e-6
      )
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'set_group_intensity': {
      const group = asString(args.group)
      const value = asNumber(args.value)
      if (!group) return errorResult('group is required.')
      if (value === null) return errorResult('value must be a number from 0 to 1.')
      const nextValue = clamp01(value)
      bridge.dispatch({
        type: 'scenes/setGroupIntensity',
        payload: { group, intensity: nextValue },
      })
      const next = await waitFor(
        bridge,
        (s) =>
          Math.abs(getGroupIntensityLevel(s.control.groupIntensity, group) - nextValue) <
          1e-6
      )
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'set_base_param': {
      const paramKey = asString(args.paramKey)
      const value = asNumber(args.value)
      const splitIndex = Math.max(0, Math.round(asNumber(args.splitIndex) ?? 0))
      if (!paramKey) return errorResult('paramKey is required.')
      if (value === null) return errorResult('value must be a number from 0 to 1.')
      const nextValue = clamp01(value)
      bridge.dispatch({
        type: 'scenes/setBaseParams',
        payload: { splitIndex, params: { [paramKey]: nextValue } },
      })
      const next = await waitFor(bridge, (s) => {
        const scene = s.control.light.byId[s.control.light.active]
        const stored = scene?.splitScenes[splitIndex]?.baseParams[paramKey]
        return typeof stored === 'number' && Math.abs(stored - nextValue) < 1e-6
      })
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    case 'get_mixer': {
      const universe = Math.min(
        DMX_MAX_UNIVERSES,
        Math.max(1, Math.round(asNumber(args.universe) ?? state.mixer.activeUniverse))
      )
      const overwrites = state.mixer.overwritesByUniverse[universe] ?? []
      const channels: { channel: number; value: number }[] = []
      for (let i = 0; i < DMX_NUM_CHANNELS; i++) {
        const value = overwrites[i]
        if (typeof value === 'number' && Number.isFinite(value)) {
          channels.push({ channel: i + 1, value })
        }
      }
      const dmxOut =
        realtime?.dmxOutByUniverse[universe - 1] ??
        (universe === 1 ? realtime?.dmxOut : undefined)
      return textResult({
        universe,
        overwrites: channels,
        outputSample: Array.isArray(dmxOut) ? dmxOut.slice(0, 16) : null,
      })
    }

    case 'set_mixer_channel': {
      const channel = asNumber(args.channel)
      const value = asNumber(args.value)
      if (channel === null || value === null) {
        return errorResult('channel (1..512) and value (0..1) are required.')
      }
      const index = Math.round(channel) - 1
      if (index < 0 || index >= DMX_NUM_CHANNELS) {
        return errorResult('channel must be 1..512.')
      }
      const universe = Math.min(
        DMX_MAX_UNIVERSES,
        Math.max(1, Math.round(asNumber(args.universe) ?? state.mixer.activeUniverse))
      )
      const nextValue = clamp01(value)
      bridge.dispatch({
        type: 'mixer/setOverwrite',
        payload: { index, value: nextValue, universe },
      })
      const next = await waitFor(bridge, (s) => {
        const stored = s.mixer.overwritesByUniverse[universe]?.[index]
        return typeof stored === 'number' && Math.abs(stored - nextValue) < 1e-6
      })
      if (!next) return unchangedResult()
      return textResult({
        universe,
        channel: index + 1,
        value: next.mixer.overwritesByUniverse[universe]?.[index] ?? nextValue,
      })
    }

    case 'clear_mixer_overwrites': {
      const universe = Math.min(
        DMX_MAX_UNIVERSES,
        Math.max(1, Math.round(asNumber(args.universe) ?? state.mixer.activeUniverse))
      )
      bridge.dispatch({
        type: 'mixer/clearOverwrites',
        payload: universe,
      })
      const next = await waitFor(bridge, (s) => {
        const overwrites = s.mixer.overwritesByUniverse[universe] ?? []
        return overwrites.every(
          (value) => typeof value !== 'number' || !Number.isFinite(value)
        )
      })
      if (!next) return unchangedResult()
      return textResult({
        universe,
        cleared: true,
        status: snapshotStatus(next, bridge.getRealtimeState()),
      })
    }

    case 'set_bpm': {
      const bpm = asNumber(args.bpm)
      if (bpm === null) return errorResult('bpm must be a number.')
      const nextBpm = Math.min(1000, Math.max(1, bpm))
      bridge.userCommand({ type: 'SetBPM', bpm: nextBpm })
      const deadline = Date.now() + WAIT_MS
      let matched = false
      while (Date.now() < deadline) {
        const time = bridge.getRealtimeState()?.time
        if (time && Math.abs(time.bpm - nextBpm) < 0.05) {
          matched = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
      const latestBpm = bridge.getRealtimeState()?.time.bpm
      if (!matched && !(typeof latestBpm === 'number' && Math.abs(latestBpm - nextBpm) < 0.05)) {
        return unchangedResult()
      }
      return textResult(
        snapshotStatus(bridge.getControlState() ?? state, bridge.getRealtimeState())
      )
    }

    case 'tap_tempo':
      bridge.userCommand({ type: 'TapTempo' })
      return textResult(
        snapshotStatus(state, bridge.getRealtimeState())
      )

    case 'set_playing': {
      const playing = asBoolean(args.playing)
      if (playing === null) return errorResult('playing must be true or false.')
      bridge.userCommand({ type: 'SetIsPlaying', isPlaying: playing })
      const deadline = Date.now() + WAIT_MS
      let matched = false
      while (Date.now() < deadline) {
        const time = bridge.getRealtimeState()?.time
        if (time && time.isPlaying === playing) {
          matched = true
          break
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
      if (!matched && bridge.getRealtimeState()?.time.isPlaying !== playing) {
        return unchangedResult()
      }
      return textResult(
        snapshotStatus(bridge.getControlState() ?? state, bridge.getRealtimeState())
      )
    }

    case 'set_auto_scene': {
      const enabled = asBoolean(args.enabled)
      if (enabled === null) return errorResult('enabled must be true or false.')
      const sceneType = parseSceneType(args.sceneType)
      bridge.dispatch({
        type: 'scenes/setAutoSceneEnabled',
        payload: { sceneType, val: enabled },
      })
      const next = await waitFor(
        bridge,
        (s) => s.control[sceneType].auto.enabled === enabled
      )
      if (!next) return unchangedResult()
      return textResult(snapshotStatus(next, bridge.getRealtimeState()))
    }

    default:
      if (isMcpRigTool(name)) {
        return executeMcpRigTool(bridge, name, rawArgs)
      }
      return errorResult(`Unknown tool: ${name}`)
  }
}
