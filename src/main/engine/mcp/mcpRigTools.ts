import type { CleanReduxState } from '../../../renderer/redux/store'
import type { Fixture, FixtureType } from '../../../shared/dmxFixtures'
import {
  DMX_MAX_UNIVERSES,
  DMX_NUM_CHANNELS,
  fixtureDmxFootprintChannelCount,
} from '../../../shared/dmxFixtures'
import type {
  McpShowBridge,
  McpToolDefinition,
  McpToolResult,
} from './mcpTools'

const WAIT_MS = 1200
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

function wrapRotationDeg(value: number): number {
  const wrapped = ((((value + 180) % 360) + 360) % 360) - 180
  return wrapped === -180 ? 180 : wrapped
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6
}

function asStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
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
  return bridge.getControlState() ?? latest
}

function cloneFixture(fixture: Fixture): Fixture {
  return JSON.parse(JSON.stringify(fixture)) as Fixture
}

function fixtureLabel(fixture: Fixture, type: FixtureType | undefined): string {
  if (typeof fixture.name === 'string' && fixture.name.trim().length > 0) {
    return fixture.name.trim()
  }
  return type?.name ?? fixture.type
}

function summarizeFixture(state: CleanReduxState, index: number) {
  const fixture = state.dmx.universe[index]
  const type = fixture ? state.dmx.fixtureTypesByID[fixture.type] : undefined
  if (!fixture) return null
  return {
    index,
    id: fixture.id ?? null,
    name: fixtureLabel(fixture, type),
    typeId: fixture.type,
    typeName: type?.name ?? fixture.type,
    universe: fixture.universe,
    channel: fixture.ch,
    footprint: type ? fixtureDmxFootprintChannelCount(type) : null,
    groups: fixture.groups ?? [],
    position: {
      x: fixture.window?.x?.pos ?? null,
      y: fixture.window?.y?.pos ?? null,
      z: fixture.window?.z?.pos ?? null,
    },
    rotation: fixture.rotation ?? { x: 0, y: 0, z: 0 },
    moverMountOrientation: fixture.moverMountOrientation ?? null,
  }
}

function listFixtures(state: CleanReduxState) {
  return state.dmx.universe
    .map((_, index) => summarizeFixture(state, index))
    .filter((item) => item !== null)
}

function findFixtureIndex(
  state: CleanReduxState,
  args: Record<string, unknown>
): number | null {
  const index = asNumber(args.index)
  if (index !== null) {
    const rounded = Math.round(index)
    if (rounded >= 0 && rounded < state.dmx.universe.length) return rounded
    return null
  }
  const id = asString(args.id) ?? asString(args.fixtureId)
  if (id) {
    const byId = state.dmx.universe.findIndex((fixture) => fixture.id === id)
    if (byId >= 0) return byId
  }
  const name = asString(args.name)
  if (!name) return null
  const lower = name.toLowerCase()
  const matches = state.dmx.universe
    .map((fixture, fixtureIndex) => ({ fixture, fixtureIndex }))
    .filter(({ fixture }) => {
      const type = state.dmx.fixtureTypesByID[fixture.type]
      return fixtureLabel(fixture, type).toLowerCase() === lower
    })
  if (matches.length === 1) return matches[0]?.fixtureIndex ?? null
  return null
}

function findFixtureType(
  state: CleanReduxState,
  args: Record<string, unknown>
): FixtureType | null {
  const id = asString(args.typeId) ?? asString(args.type)
  if (id && state.dmx.fixtureTypesByID[id]) return state.dmx.fixtureTypesByID[id]
  const name = asString(args.typeName) ?? asString(args.type)
  if (!name) return null
  const lower = name.toLowerCase()
  const matchId = state.dmx.fixtureTypes.find((typeId) => {
    const type = state.dmx.fixtureTypesByID[typeId]
    return (
      typeId === name ||
      (typeof type?.name === 'string' && type.name.toLowerCase() === lower)
    )
  })
  return matchId ? state.dmx.fixtureTypesByID[matchId] ?? null : null
}

function rangesOverlap(
  aStart: number,
  aCount: number,
  bStart: number,
  bCount: number
): boolean {
  const aEnd = aStart + aCount - 1
  const bEnd = bStart + bCount - 1
  return aStart <= bEnd && bStart <= aEnd
}

function patchFits(
  state: CleanReduxState,
  universe: number,
  channel: number,
  footprint: number,
  ignoreIndex: number | null
): string | null {
  if (channel < 1 || channel > DMX_NUM_CHANNELS) {
    return 'channel must be 1..512.'
  }
  if (channel + footprint - 1 > DMX_NUM_CHANNELS) {
    return `Fixture needs ${footprint} channels and does not fit at channel ${channel}.`
  }
  for (let i = 0; i < state.dmx.universe.length; i++) {
    if (ignoreIndex !== null && i === ignoreIndex) continue
    const other = state.dmx.universe[i]
    if (!other || other.universe !== universe) continue
    const otherType = state.dmx.fixtureTypesByID[other.type]
    const otherCount = otherType
      ? fixtureDmxFootprintChannelCount(otherType)
      : 1
    if (rangesOverlap(channel, footprint, other.ch, otherCount)) {
      return `Address overlaps ${fixtureLabel(other, otherType)} at universe ${universe} channel ${other.ch}.`
    }
  }
  return null
}

function rigSnapshot(state: CleanReduxState) {
  const settings = state.control.device.connectionSettings
  return {
    universeCount: settings.universeCount,
    activeUniverse: state.dmx.activeUniverse,
    fixtures: listFixtures(state),
    stage: state.dmx.stage,
    zDepthOn: state.gui.fxtrDepthOn === true,
    lighting3d: state.dmx.lighting3d,
    dmx: {
      connected: state.gui.dmx.connected,
      available: state.gui.dmx.available.map((device) => ({
        connectionId: device.connectionId,
        name: device.name,
        universe: settings.dmxUniverseByDevice[device.connectionId] ?? null,
      })),
      artNetIpByUniverse: settings.artNetIpByUniverse,
      sacnEnabled: settings.sacnEnabled === true,
      sacnPriority: settings.sacnPriority,
      sacnByUniverse: settings.sacnByUniverse,
      openDmxRefreshRateHz: settings.openDmxRefreshRateHz,
    },
  }
}

export const MCP_RIG_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_rig',
    description:
      'Read the patched rig: fixtures, universes, stage, DMX device assignment, Art-Net, and sACN.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_fixture_types',
    description: 'List fixture types in the project library that can be patched.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_fixtures',
    description: 'List patched DMX fixtures with address, universe, and stage position.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'add_fixture',
    description:
      'Patch a fixture from the library onto a universe and start channel, same as the Universe page.',
    inputSchema: {
      type: 'object',
      properties: {
        typeId: { type: 'string' },
        typeName: { type: 'string' },
        type: { type: 'string', description: 'Fixture type id or name.' },
        universe: { type: 'number' },
        channel: { type: 'number', description: '1-based start channel.' },
        name: { type: 'string' },
        x: { type: 'number', description: 'Normalized stage X 0..1.' },
        y: { type: 'number', description: 'Normalized stage Y 0..1.' },
        z: { type: 'number', description: 'Normalized stage Z 0..1.' },
        groups: { type: 'array', items: { type: 'string' } },
      },
      required: ['channel'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_fixture',
    description:
      'Edit a patched fixture: name, type, groups, mover mount, or other patch fields the host UI already writes.',
    inputSchema: {
      type: 'object',
      properties: {
        index: { type: 'number' },
        id: { type: 'string' },
        name: { type: 'string' },
        newName: { type: 'string' },
        typeId: { type: 'string' },
        typeName: { type: 'string' },
        groups: { type: 'array', items: { type: 'string' } },
        moverMountOrientation: { type: 'string', enum: ['upright', 'inverted'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'remove_fixture',
    description: 'Remove a patched fixture from the universe.',
    inputSchema: {
      type: 'object',
      properties: {
        index: { type: 'number' },
        id: { type: 'string' },
        name: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'patch_fixture',
    description:
      'Move a patched fixture to a start channel and/or DMX universe. Preserves identity, name, groups, and stage position.',
    inputSchema: {
      type: 'object',
      properties: {
        index: { type: 'number' },
        id: { type: 'string' },
        name: { type: 'string' },
        channel: { type: 'number' },
        universe: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_fixture_position',
    description:
      'Set a fixture stage position. x/y/z are normalized 0..1, matching Fixture Placement.',
    inputSchema: {
      type: 'object',
      properties: {
        index: { type: 'number' },
        id: { type: 'string' },
        name: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        z: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_fixture_rotation',
    description: 'Set fixture rotation in degrees on x/y/z.',
    inputSchema: {
      type: 'object',
      properties: {
        index: { type: 'number' },
        id: { type: 'string' },
        name: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        z: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_stage',
    description: 'Read stage size, units, Z-depth, and Lighting 3D room settings.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'set_stage',
    description: 'Set stage units and dimensions, and optional Z-depth / Lighting 3D room flags.',
    inputSchema: {
      type: 'object',
      properties: {
        unit: { type: 'string', enum: ['ft', 'm'] },
        widthFt: { type: 'number' },
        heightFt: { type: 'number' },
        depthFt: { type: 'number' },
        zDepthOn: { type: 'boolean' },
        roomEnabled: { type: 'boolean' },
        roomWidthFt: { type: 'number' },
        roomDepthFt: { type: 'number' },
        roomHeightFt: { type: 'number' },
        showCurtain: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_universe_count',
    description: 'Set how many DMX universes the project uses (1..16).',
    inputSchema: {
      type: 'object',
      properties: { count: { type: 'number' } },
      required: ['count'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_active_universe',
    description: 'Select the active DMX universe in the patch view.',
    inputSchema: {
      type: 'object',
      properties: { universe: { type: 'number' } },
      required: ['universe'],
      additionalProperties: false,
    },
  },
  {
    name: 'assign_dmx_universe',
    description: 'Assign a USB DMX device to a universe.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        universe: { type: 'number' },
      },
      required: ['connectionId', 'universe'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_artnet_route',
    description: 'Set or clear the Art-Net destination IP for a universe. Empty IP turns the route off.',
    inputSchema: {
      type: 'object',
      properties: {
        universe: { type: 'number' },
        ip: { type: 'string' },
      },
      required: ['universe'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_sacn',
    description: 'Enable sACN and optionally set priority or a universe route.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        priority: { type: 'number' },
        universe: { type: 'number' },
        routeEnabled: { type: 'boolean' },
        sacnUniverse: { type: 'number' },
        destination: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'set_open_dmx_refresh_rate',
    description: 'Set Open DMX USB refresh rate in Hz.',
    inputSchema: {
      type: 'object',
      properties: { hz: { type: 'number' } },
      required: ['hz'],
      additionalProperties: false,
    },
  },
]

const RIG_TOOL_NAMES = new Set(MCP_RIG_TOOLS.map((tool) => tool.name))

export function isMcpRigTool(name: string): boolean {
  return RIG_TOOL_NAMES.has(name)
}

export async function executeMcpRigTool(
  bridge: McpShowBridge,
  name: string,
  rawArgs: unknown
): Promise<McpToolResult> {
  const args = asRecord(rawArgs)
  const state = bridge.getControlState()
  if (!state) {
    return errorResult('Show is not ready. Open Captivate and load a project.')
  }

  switch (name) {
    case 'get_rig':
      return textResult(rigSnapshot(state))

    case 'list_fixture_types':
      return textResult({
        fixtureTypes: state.dmx.fixtureTypes.map((id) => {
          const type = state.dmx.fixtureTypesByID[id]
          return {
            id,
            name: type?.name ?? id,
            manufacturer: type?.manufacturer ?? null,
            footprint: type ? fixtureDmxFootprintChannelCount(type) : 0,
            groups: type?.groups ?? [],
          }
        }),
      })

    case 'list_fixtures':
      return textResult({ fixtures: listFixtures(state) })

    case 'add_fixture': {
      const type = findFixtureType(state, args)
      const channel = asNumber(args.channel)
      if (!type) return errorResult('Fixture type not found. Pass typeId, typeName, or type.')
      if (channel === null) return errorResult('channel is required.')
      const universe = Math.min(
        state.control.device.connectionSettings.universeCount,
        Math.max(1, Math.round(asNumber(args.universe) ?? state.dmx.activeUniverse))
      )
      const start = Math.round(channel)
      const footprint = fixtureDmxFootprintChannelCount(type)
      const fitError = patchFits(state, universe, start, footprint, null)
      if (fitError) return errorResult(fitError)
      const fixture: Fixture = {
        name: asString(args.name) ?? type.name,
        ch: start,
        universe,
        type: type.id,
        window: {
          x: { pos: clamp01(asNumber(args.x) ?? 0.5), width: 0 },
          y: { pos: clamp01(asNumber(args.y) ?? 0.5), width: 0 },
          z: { pos: clamp01(asNumber(args.z) ?? 1), width: 0 },
        },
        groups: asStringList(args.groups) ?? [],
      }
      bridge.dispatch({ type: 'dmx/addFixture', payload: fixture })
      const next = await waitFor(bridge, (s) =>
        s.dmx.universe.some(
          (item) =>
            item.universe === universe &&
            item.ch === start &&
            item.type === type.id
        )
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'edit_fixture': {
      const index = findFixtureIndex(state, args)
      if (index === null) return errorResult('Fixture not found. Pass index, id, or unique name.')
      const fixture = state.dmx.universe[index]
      if (!fixture) return errorResult('Fixture not found.')
      const newName = asString(args.newName)
      if (newName) {
        bridge.dispatch({
          type: 'dmx/setFixtureName',
          payload: { index, name: newName },
        })
      }
      const groups = asStringList(args.groups)
      if (groups) {
        bridge.dispatch({
          type: 'dmx/setFixtureGroups',
          payload: { index, groups },
        })
      }
      const orientation = asString(args.moverMountOrientation)
      if (orientation === 'upright' || orientation === 'inverted') {
        if (!fixture.id) return errorResult('Fixture has no id for mount orientation.')
        bridge.dispatch({
          type: 'dmx/setFixtureMoverMountOrientation',
          payload: { fixtureId: fixture.id, orientation },
        })
      }
      const nextType = findFixtureType(state, {
        typeId: args.typeId,
        typeName: args.typeName,
        type: args.typeId ?? args.typeName,
      })
      if (args.typeId !== undefined || args.typeName !== undefined) {
        if (!nextType) return errorResult('Fixture type not found.')
        const footprint = fixtureDmxFootprintChannelCount(nextType)
        const fitError = patchFits(
          state,
          fixture.universe,
          fixture.ch,
          footprint,
          index
        )
        if (fitError) return errorResult(fitError)
        const replacement = cloneFixture(fixture)
        replacement.type = nextType.id
        if (typeof fixture.id === 'string' && fixture.id.length > 0) {
          bridge.dispatch({
            type: 'scenes/removeAtmosFxtr',
            payload: fixture.id,
          })
        }
        bridge.dispatch({ type: 'dmx/removeFixture', payload: index })
        bridge.dispatch({ type: 'dmx/addFixture', payload: replacement })
      }
      const fixtureId = fixture.id
      const next = await waitFor(bridge, (s) => {
        const currentIndex = fixtureId
          ? s.dmx.universe.findIndex((item) => item.id === fixtureId)
          : index
        const current = currentIndex >= 0 ? s.dmx.universe[currentIndex] : undefined
        if (!current) return false
        if (newName && (current.name ?? '').trim() !== newName) return false
        if (groups) {
          const currentGroups = current.groups ?? []
          if (
            currentGroups.length !== groups.length ||
            groups.some((group, groupIndex) => currentGroups[groupIndex] !== group)
          ) {
            return false
          }
        }
        if (
          (orientation === 'upright' || orientation === 'inverted') &&
          current.moverMountOrientation !== orientation
        ) {
          return false
        }
        if (
          (args.typeId !== undefined || args.typeName !== undefined) &&
          nextType &&
          current.type !== nextType.id
        ) {
          return false
        }
        return true
      })
      const resolved = next ?? state
      const nextIndex =
        fixtureId != null
          ? resolved.dmx.universe.findIndex((item) => item.id === fixtureId)
          : index
      return textResult({
        fixture: nextIndex >= 0 ? summarizeFixture(resolved, nextIndex) : null,
        rig: rigSnapshot(resolved),
      })
    }

    case 'remove_fixture': {
      const index = findFixtureIndex(state, args)
      if (index === null) return errorResult('Fixture not found. Pass index, id, or unique name.')
      const fixture = state.dmx.universe[index]
      const fixtureId =
        typeof fixture?.id === 'string' ? fixture.id.trim() : ''
      bridge.dispatch({ type: 'dmx/removeFixture', payload: index })
      if (fixtureId.length > 0) {
        bridge.dispatch({ type: 'scenes/removeAtmosFxtr', payload: fixtureId })
      }
      const next = await waitFor(
        bridge,
        (s) => s.dmx.universe.length === state.dmx.universe.length - 1
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'patch_fixture': {
      const index = findFixtureIndex(state, args)
      if (index === null) return errorResult('Fixture not found. Pass index, id, or unique name.')
      const fixture = state.dmx.universe[index]
      if (!fixture) return errorResult('Fixture not found.')
      const type = state.dmx.fixtureTypesByID[fixture.type]
      if (!type) return errorResult('Fixture type is missing from the library.')
      const channel = Math.round(asNumber(args.channel) ?? fixture.ch)
      const universe = Math.min(
        state.control.device.connectionSettings.universeCount,
        Math.max(1, Math.round(asNumber(args.universe) ?? fixture.universe))
      )
      const footprint = fixtureDmxFootprintChannelCount(type)
      const fitError = patchFits(state, universe, channel, footprint, index)
      if (fitError) return errorResult(fitError)
      const replacement = cloneFixture(fixture)
      replacement.ch = channel
      replacement.universe = universe
      const fixtureId = fixture.id
      bridge.dispatch({ type: 'dmx/removeFixture', payload: index })
      bridge.dispatch({ type: 'dmx/addFixture', payload: replacement })
      const next = await waitFor(bridge, (s) =>
        s.dmx.universe.some(
          (item) =>
            (fixtureId ? item.id === fixtureId : item.type === fixture.type) &&
            item.ch === channel &&
            item.universe === universe
        )
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'set_fixture_position': {
      const index = findFixtureIndex(state, args)
      if (index === null) return errorResult('Fixture not found. Pass index, id, or unique name.')
      const x = asNumber(args.x)
      const y = asNumber(args.y)
      const z = asNumber(args.z)
      if (x === null && y === null && z === null) {
        return errorResult('Pass at least one of x, y, or z.')
      }
      const payload: { index: number; x?: number; y?: number; z?: number } = {
        index,
      }
      if (x !== null) payload.x = clamp01(x)
      if (y !== null) payload.y = clamp01(y)
      if (z !== null) payload.z = clamp01(z)
      if (z !== null && state.gui.fxtrDepthOn !== true) {
        bridge.dispatch({ type: 'gui/setFxtrDepthOn', payload: true })
      }
      bridge.dispatch({ type: 'dmx/setFixtureWindow', payload })
      const next = await waitFor(bridge, (s) => {
        const window = s.dmx.universe[index]?.window
        if (!window) return false
        if (x !== null && Math.abs((window.x?.pos ?? -1) - clamp01(x)) > 1e-6) {
          return false
        }
        if (y !== null && Math.abs((window.y?.pos ?? -1) - clamp01(y)) > 1e-6) {
          return false
        }
        if (z !== null && Math.abs((window.z?.pos ?? -1) - clamp01(z)) > 1e-6) {
          return false
        }
        return true
      })
      return textResult({
        fixture: summarizeFixture(next ?? state, index),
      })
    }

    case 'set_fixture_rotation': {
      const index = findFixtureIndex(state, args)
      if (index === null) return errorResult('Fixture not found. Pass index, id, or unique name.')
      const x = asNumber(args.x)
      const y = asNumber(args.y)
      const z = asNumber(args.z)
      if (x === null && y === null && z === null) {
        return errorResult('Pass at least one of x, y, or z.')
      }
      const payload: { index: number; x?: number; y?: number; z?: number } = {
        index,
      }
      if (x !== null) payload.x = x
      if (y !== null) payload.y = y
      if (z !== null) payload.z = z
      bridge.dispatch({ type: 'dmx/setFixtureRotation', payload })
      const next = await waitFor(bridge, (s) => {
        const rotation = s.dmx.universe[index]?.rotation
        if (!rotation) return false
        if (x !== null && !nearlyEqual(rotation.x ?? 0, wrapRotationDeg(x))) {
          return false
        }
        if (y !== null && !nearlyEqual(rotation.y ?? 0, wrapRotationDeg(y))) {
          return false
        }
        if (z !== null && !nearlyEqual(rotation.z ?? 0, wrapRotationDeg(z))) {
          return false
        }
        return true
      })
      return textResult({
        fixture: summarizeFixture(next ?? state, index),
      })
    }

    case 'get_stage':
      return textResult({
        stage: state.dmx.stage,
        zDepthOn: state.gui.fxtrDepthOn === true,
        lighting3d: state.dmx.lighting3d,
      })

    case 'set_stage': {
      const unit = asString(args.unit)
      if (unit === 'ft' || unit === 'm') {
        bridge.dispatch({ type: 'dmx/setStageUnits', payload: unit })
      }
      const dims: { widthFt?: number; heightFt?: number; depthFt?: number } = {}
      const widthFt = asNumber(args.widthFt)
      const heightFt = asNumber(args.heightFt)
      const depthFt = asNumber(args.depthFt)
      if (widthFt !== null) dims.widthFt = widthFt
      if (heightFt !== null) dims.heightFt = heightFt
      if (depthFt !== null) dims.depthFt = depthFt
      if (Object.keys(dims).length > 0) {
        bridge.dispatch({ type: 'dmx/setStageDimensions', payload: dims })
      }
      const zDepthOn = asBoolean(args.zDepthOn)
      if (zDepthOn !== null) {
        bridge.dispatch({ type: 'gui/setFxtrDepthOn', payload: zDepthOn })
      }
      const lighting: Record<string, unknown> = {}
      const roomEnabled = asBoolean(args.roomEnabled)
      const showCurtain = asBoolean(args.showCurtain)
      const roomWidthFt = asNumber(args.roomWidthFt)
      const roomDepthFt = asNumber(args.roomDepthFt)
      const roomHeightFt = asNumber(args.roomHeightFt)
      if (roomEnabled !== null) lighting.roomEnabled = roomEnabled
      if (showCurtain !== null) lighting.showCurtain = showCurtain
      if (roomWidthFt !== null) lighting.roomWidthFt = roomWidthFt
      if (roomDepthFt !== null) lighting.roomDepthFt = roomDepthFt
      if (roomHeightFt !== null) lighting.roomHeightFt = roomHeightFt
      if (Object.keys(lighting).length > 0) {
        bridge.dispatch({ type: 'dmx/setLighting3DSettings', payload: lighting })
      }
      const next = await waitFor(bridge, (s) => {
        if (unit === 'ft' || unit === 'm') {
          if (s.dmx.stage.unit !== unit) return false
        }
        if (widthFt !== null && !nearlyEqual(s.dmx.stage.widthFt, widthFt)) {
          return false
        }
        if (heightFt !== null && !nearlyEqual(s.dmx.stage.heightFt, heightFt)) {
          return false
        }
        if (depthFt !== null && !nearlyEqual(s.dmx.stage.depthFt, depthFt)) {
          return false
        }
        if (zDepthOn !== null && (s.gui.fxtrDepthOn === true) !== zDepthOn) {
          return false
        }
        if (roomEnabled !== null && s.dmx.lighting3d.roomEnabled !== roomEnabled) {
          return false
        }
        if (showCurtain !== null && s.dmx.lighting3d.showCurtain !== showCurtain) {
          return false
        }
        if (
          roomWidthFt !== null &&
          !nearlyEqual(s.dmx.lighting3d.roomWidthFt, roomWidthFt)
        ) {
          return false
        }
        if (
          roomDepthFt !== null &&
          !nearlyEqual(s.dmx.lighting3d.roomDepthFt, roomDepthFt)
        ) {
          return false
        }
        if (
          roomHeightFt !== null &&
          !nearlyEqual(s.dmx.lighting3d.roomHeightFt, roomHeightFt)
        ) {
          return false
        }
        return true
      })
      return textResult({
        stage: (next ?? state).dmx.stage,
        zDepthOn: (next ?? state).gui.fxtrDepthOn === true,
        lighting3d: (next ?? state).dmx.lighting3d,
      })
    }

    case 'set_universe_count': {
      const count = asNumber(args.count)
      if (count === null) return errorResult('count must be a number from 1 to 16.')
      const nextCount = Math.min(DMX_MAX_UNIVERSES, Math.max(1, Math.round(count)))
      bridge.dispatch({ type: 'scenes/setUniverseCount', payload: nextCount })
      const counted = await waitFor(
        bridge,
        (s) => s.control.device.connectionSettings.universeCount === nextCount
      )
      const afterCount = counted ?? bridge.getControlState() ?? state
      if (afterCount.dmx.activeUniverse > nextCount) {
        bridge.dispatch({ type: 'dmx/setActiveUniverse', payload: nextCount })
      }
      const next = await waitFor(
        bridge,
        (s) =>
          s.control.device.connectionSettings.universeCount === nextCount &&
          s.dmx.activeUniverse <= nextCount
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'set_active_universe': {
      const universe = asNumber(args.universe)
      if (universe === null) return errorResult('universe is required.')
      const nextUniverse = Math.min(
        state.control.device.connectionSettings.universeCount,
        Math.max(1, Math.round(universe))
      )
      bridge.dispatch({ type: 'dmx/setActiveUniverse', payload: nextUniverse })
      const next = await waitFor(
        bridge,
        (s) => s.dmx.activeUniverse === nextUniverse
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'assign_dmx_universe': {
      const connectionId = asString(args.connectionId)
      const universe = asNumber(args.universe)
      if (!connectionId || universe === null) {
        return errorResult('connectionId and universe are required.')
      }
      bridge.dispatch({
        type: 'scenes/setDmxDeviceUniverse',
        payload: { connectionId, universe: Math.round(universe) },
      })
      const next = await waitFor(
        bridge,
        (s) =>
          s.control.device.connectionSettings.dmxUniverseByDevice[connectionId] ===
          Math.round(universe)
      )
      return textResult(rigSnapshot(next ?? state))
    }

    case 'set_artnet_route': {
      const universe = asNumber(args.universe)
      if (universe === null) return errorResult('universe is required.')
      const ip = typeof args.ip === 'string' ? args.ip : ''
      bridge.dispatch({
        type: 'scenes/setArtNetUniverseRoute',
        payload: { universe: Math.round(universe), ip },
      })
      const universeIndex = Math.round(universe)
      const next = await waitFor(bridge, (s) => {
        const current =
          s.control.device.connectionSettings.artNetIpByUniverse[universeIndex] ??
          ''
        return current === ip
      })
      return textResult(rigSnapshot(next ?? state))
    }

    case 'set_sacn': {
      const enabled = asBoolean(args.enabled)
      if (enabled !== null) {
        bridge.dispatch({ type: 'scenes/setSacnEnabled', payload: enabled })
      }
      const priority = asNumber(args.priority)
      if (priority !== null) {
        bridge.dispatch({ type: 'scenes/setSacnPriority', payload: priority })
      }
      const universe = asNumber(args.universe)
      if (universe !== null) {
        const payload: {
          universe: number
          enabled?: boolean
          sacnUniverse?: number
          destination?: string
        } = { universe: Math.round(universe) }
        const routeEnabled = asBoolean(args.routeEnabled)
        const sacnUniverse = asNumber(args.sacnUniverse)
        if (routeEnabled !== null) payload.enabled = routeEnabled
        if (sacnUniverse !== null) payload.sacnUniverse = sacnUniverse
        if (typeof args.destination === 'string') {
          payload.destination = args.destination
        }
        bridge.dispatch({ type: 'scenes/setSacnUniverseRoute', payload })
      }
      const next = await waitFor(bridge, (s) => {
        const settings = s.control.device.connectionSettings
        if (enabled !== null && (settings.sacnEnabled === true) !== enabled) {
          return false
        }
        if (priority !== null && settings.sacnPriority !== priority) {
          return false
        }
        if (universe !== null) {
          const route = settings.sacnByUniverse[Math.round(universe)]
          const routeEnabled = asBoolean(args.routeEnabled)
          const sacnUniverse = asNumber(args.sacnUniverse)
          if (routeEnabled !== null && (route?.enabled === true) !== routeEnabled) {
            return false
          }
          if (
            sacnUniverse !== null &&
            route?.universe !== Math.round(sacnUniverse)
          ) {
            return false
          }
          if (
            typeof args.destination === 'string' &&
            (route?.destination ?? '') !== args.destination
          ) {
            return false
          }
        }
        return true
      })
      return textResult(rigSnapshot(next ?? state))
    }

    case 'set_open_dmx_refresh_rate': {
      const hz = asNumber(args.hz)
      if (hz === null) return errorResult('hz is required.')
      const nextHz = Math.min(40, Math.max(5, Math.round(hz)))
      bridge.dispatch({
        type: 'scenes/setOpenDmxRefreshRateHz',
        payload: nextHz,
      })
      const next = await waitFor(
        bridge,
        (s) => s.control.device.connectionSettings.openDmxRefreshRateHz === nextHz
      )
      return textResult(rigSnapshot(next ?? state))
    }

    default:
      return errorResult(`Unknown tool: ${name}`)
  }
}
