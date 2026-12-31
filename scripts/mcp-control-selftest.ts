/**
 * MCP handshake, tool list, PIN gate, and a live-control round-trip.
 * Run: npx ts-node --transpile-only scripts/mcp-control-selftest.ts
 */
import http from 'http'
import Module from 'module'
import path from 'path'
import { McpHttpServer } from '../src/main/engine/mcp/mcpHttpServer'
import type { McpShowBridge } from '../src/main/engine/mcp/mcpTools'
import type { CleanReduxState } from '../src/renderer/redux/store'
import type { RealtimeState } from '../src/renderer/redux/realtimeStore'
import { initRealtimeState } from '../src/renderer/redux/realtimeStore'
import { MCP_TOOLS } from '../src/main/engine/mcp/mcpTools'
import { MCP_RIG_TOOLS } from '../src/main/engine/mcp/mcpRigTools'
import type { Fixture } from '../src/shared/dmxFixtures'

function installRendererResolveHooks() {
  const srcRoot = path.join(__dirname, '..', 'src')
  const resolver = Module as unknown as {
    _resolveFilename: (
      request: string,
      parent: unknown,
      isMain: boolean,
      options: unknown
    ) => string
  }
  const original = resolver._resolveFilename
  resolver._resolveFilename = function (request, parent, isMain, options) {
    let next = request
    if (
      typeof request === 'string' &&
      !request.startsWith('.') &&
      !path.isAbsolute(request)
    ) {
      const candidate = path.join(srcRoot, request)
      try {
        next = original.call(this, candidate, parent, isMain, options)
      } catch {
        next = request
      }
    }
    return original.call(this, next, parent, isMain, options)
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

type MockShow = {
  state: CleanReduxState
  realtime: RealtimeState
  bridge: McpShowBridge
}

function createMockShow(): MockShow {
  const lightId = 'scene-a'
  const visualId = 'visual-a'
  const shotId = 'shot-a'
  const padId = 'pad-a'
  const state = {
    dmx: {
      universe: [] as Fixture[],
      fixtureTypes: ['par-1'],
      fixtureTypesByID: {
        'par-1': {
          id: 'par-1',
          name: 'Par',
          manufacturer: 'Test',
          intensity: 1,
          channels: [{}, {}, {}, {}],
          subFixtures: [],
          groups: [],
        },
      },
      activeUniverse: 1,
      stage: { unit: 'ft', widthFt: 24, heightFt: 12, depthFt: 18 },
      lighting3d: {
        showCurtain: true,
        showBoundsOverlay: true,
        environmentFog: 0.65,
        roomEnabled: false,
        roomWidthFt: 36,
        roomDepthFt: 24,
        roomHeightFt: 16,
      },
    },
    gui: {
      blackout: false,
      fxtrDepthOn: false,
      dmx: { connected: ['usb-1'], available: [] },
    },
    control: {
      master: 1,
      groupIntensity: {},
      device: {
        connectable: { midi: [], midiOut: [], dmx: [], artNet: [] },
        connectionSettings: {
          universeCount: 1,
          dmxUniverseByDevice: {},
          dmxUsbUseWidgetProtocolByDevice: {},
          artNetIpByUniverse: {},
          sacnEnabled: false,
          sacnPriority: 100,
          sacnByUniverse: {},
          openDmxRefreshRateHz: 30,
        },
      },
      light: {
        ids: [lightId, 'scene-b'],
        byId: {
          [lightId]: {
            name: 'Warm',
            autoEnabled: false,
            epicness: 0,
            splitScenes: [{ baseParams: { brightness: 0.5 } }],
            performanceRoutes: {},
          },
          'scene-b': {
            name: 'Pulse',
            autoEnabled: false,
            epicness: 0.4,
            splitScenes: [{ baseParams: { brightness: 0.8 } }],
            performanceRoutes: {},
          },
        },
        active: lightId,
        auto: { enabled: false },
      },
      visual: {
        ids: [visualId],
        byId: {
          [visualId]: { name: 'Wash', autoEnabled: true, epicness: 0 },
        },
        active: visualId,
        auto: { enabled: false },
      },
      performance: {
        order: [padId],
        controls: {
          [padId]: { id: padId, kind: 'pad', label: 'Hit', value: 0 },
        },
      },
      oneShots: {
        ids: [shotId],
        byId: { [shotId]: { name: 'Strobe', beats: 1 } },
        playing: [],
      },
    },
    mixer: {
      activeUniverse: 1,
      overwritesByUniverse: {},
    },
  } as unknown as CleanReduxState

  const realtime = initRealtimeState()
  realtime.time.bpm = 120
  realtime.time.isPlaying = true
  realtime.dmxOut[0] = 12

  const bridge: McpShowBridge = {
    getControlState: () => state,
    getRealtimeState: () => realtime,
    dispatch: (action) => {
      const type = action.type
      const payload = action.payload as Record<string, unknown> | boolean | number | string
      if (type === 'gui/setBlackout') {
        state.gui.blackout = payload === true
      } else if (type === 'scenes/setMaster' && typeof payload === 'number') {
        state.control.master = payload
      } else if (type === 'scenes/setActiveSceneIndex') {
        const p = payload as { sceneType: 'light' | 'visual'; val: number }
        const scenes = state.control[p.sceneType]
        const id = scenes.ids[p.val]
        if (id) scenes.active = id
      } else if (type === 'scenes/triggerOneShot') {
        const p = payload as { id: string; startBeat: number }
        state.control.oneShots.playing = [
          { id: p.id, startBeat: p.startBeat },
        ]
      } else if (type === 'mixer/setOverwrite') {
        const p = payload as { index: number; value: number; universe?: number }
        const universe = p.universe ?? 1
        if (!state.mixer.overwritesByUniverse[universe]) {
          state.mixer.overwritesByUniverse[universe] = []
        }
        state.mixer.overwritesByUniverse[universe][p.index] = p.value
      } else if (type === 'scenes/setPerformanceControlValue') {
        const p = payload as { id: string; value: number }
        const control = state.control.performance.controls[p.id]
        if (control) control.value = p.value
      } else if (type === 'scenes/firePerformancePad' && typeof payload === 'string') {
        const control = state.control.performance.controls[payload]
        if (control) control.value = 1
      } else if (type === 'dmx/addFixture') {
        const fixture = { ...(payload as Fixture) }
        if (!fixture.id) fixture.id = `fx-${state.dmx.universe.length + 1}`
        state.dmx.universe.push(fixture)
      } else if (type === 'scenes/clearDmxDeviceUniverse') {
        const p = payload as { connectionId: string }
        delete state.control.device.connectionSettings.dmxUniverseByDevice[
          p.connectionId
        ]
      } else if (type === 'dmx/addFixtureType') {
        const fixtureType = payload as { id: string; name: string }
        if (!state.dmx.fixtureTypes.includes(fixtureType.id)) {
          state.dmx.fixtureTypes.push(fixtureType.id)
        }
        state.dmx.fixtureTypesByID[fixtureType.id] = fixtureType as never
      } else if (type === 'dmx/removeFixture' && typeof payload === 'number') {
        state.dmx.universe.splice(payload, 1)
      } else if (type === 'dmx/setFixtureWindow') {
        const p = payload as { index: number; x?: number; y?: number; z?: number }
        const fixture = state.dmx.universe[p.index]
        if (fixture) {
          if (p.x !== undefined) fixture.window.x = { pos: p.x, width: 0 }
          if (p.y !== undefined) fixture.window.y = { pos: p.y, width: 0 }
          if (p.z !== undefined) fixture.window.z = { pos: p.z, width: 0 }
        }
      } else if (type === 'dmx/setStageDimensions') {
        const p = payload as { widthFt?: number; heightFt?: number; depthFt?: number }
        state.dmx.stage = { ...state.dmx.stage, ...p }
      } else if (type === 'scenes/setUniverseCount' && typeof payload === 'number') {
        state.control.device.connectionSettings.universeCount = payload
      } else if (type === 'gui/setFxtrDepthOn') {
        state.gui.fxtrDepthOn = payload === true
      }
    },
    userCommand: (command) => {
      if (command.type === 'SetBPM') realtime.time.bpm = command.bpm
      if (command.type === 'SetIsPlaying') realtime.time.isPlaying = command.isPlaying
    },
  }

  return { state, realtime, bridge }
}

function request(options: {
  port: number
  method?: string
  path?: string
  headers?: Record<string, string>
  body?: unknown
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: unknown }> {
  const body =
    options.body === undefined ? undefined : JSON.stringify(options.body)
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        path: options.path ?? '/mcp',
        method: options.method ?? 'POST',
        headers: {
          Accept: 'application/json, text/event-stream',
          ...(body
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body),
              }
            : {}),
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk) => chunks.push(chunk as Buffer))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let json: unknown = null
          if (text.length > 0) {
            try {
              json = JSON.parse(text)
            } catch {
              json = text
            }
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json })
        })
      }
    )
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

async function main() {
  installRendererResolveHooks()
  const pin = '246810'
  const mock = createMockShow()
  const server = new McpHttpServer({
    settings: { enabled: true, port: 18766 },
    getPin: () => pin,
    getAppVersion: () => '1.3.3-test',
    bridge: mock.bridge,
  })
  const status = await server.start()
  assert(status.running, `server started: ${status.lastError ?? ''}`)
  const port = status.port

  try {
    const denied = await request({
      port,
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'selftest', version: '0' },
        },
      },
    })
    assert(denied.status === 401, 'missing PIN is rejected')

    const init = await request({
      port,
      headers: { Authorization: `Bearer ${pin}` },
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'selftest', version: '0' },
        },
      },
    })
    assert(init.status === 200, 'initialize succeeds with PIN')
    const sessionId = init.headers['mcp-session-id']
    assert(typeof sessionId === 'string' && sessionId.length > 0, 'session id issued')
    const initResult = init.json as {
      result?: { serverInfo?: { name?: string }; capabilities?: { tools?: unknown } }
    }
    assert(initResult.result?.serverInfo?.name === 'captivate-2', 'server name')
    assert(initResult.result?.capabilities?.tools, 'tools capability')

    const initialized = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    })
    assert(initialized.status === 202, 'initialized notification accepted')

    const listed = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    })
    const tools = (listed.json as { result?: { tools?: { name: string }[] } }).result
      ?.tools
    assert(Array.isArray(tools), 'tools/list returns tools')
    const expectedTools = [...MCP_TOOLS, ...MCP_RIG_TOOLS]
    assert(
      tools.map((tool) => tool.name).join(',') ===
        expectedTools.map((tool) => tool.name).join(','),
      'tools/list matches registered tools'
    )
    assert(
      tools.some((tool) => tool.name === 'set_blackout'),
      'set_blackout is listed'
    )
    assert(
      tools.some((tool) => tool.name === 'add_fixture'),
      'add_fixture is listed'
    )
    assert(
      tools.some((tool) => tool.name === 'import_fixture_library'),
      'import_fixture_library is listed'
    )

    const before = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_status', arguments: {} },
      },
    })
    const beforeText = (
      before.json as { result?: { content?: { text?: string }[] } }
    ).result?.content?.[0]?.text
    assert(typeof beforeText === 'string', 'get_status returns text')
    const beforeStatus = JSON.parse(beforeText) as { blackout: boolean }
    assert(beforeStatus.blackout === false, 'blackout starts off')

    const blackout = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'set_blackout', arguments: { enabled: true } },
      },
    })
    const blackoutText = (
      blackout.json as { result?: { content?: { text?: string }[]; isError?: boolean } }
    ).result
    assert(blackoutText?.isError !== true, 'set_blackout succeeds')
    const afterStatus = JSON.parse(blackoutText?.content?.[0]?.text ?? '{}') as {
      blackout: boolean
    }
    assert(afterStatus.blackout === true, 'blackout round-trip updates show state')
    assert(mock.state.gui.blackout === true, 'dispatch reached the show bridge')

    const imported = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: {
          name: 'import_fixture_library',
          arguments: {
            library: {
              schema: 'captivate.fixture-library',
              version: 2,
              fixtures: [
                {
                  id: 'par-import',
                  name: 'Imported Par',
                  manufacturer: 'Test',
                  intensity: 1,
                  channels: [{}, {}, {}],
                  subFixtures: [],
                  groups: [],
                },
              ],
            },
          },
        },
      },
    })
    const importedResult = (
      imported.json as { result?: { content?: { text?: string }[]; isError?: boolean } }
    ).result
    assert(
      importedResult?.isError !== true,
      `import_fixture_library succeeds: ${importedResult?.content?.[0]?.text ?? ''}`
    )
    assert(
      mock.state.dmx.fixtureTypesByID['par-import'] !== undefined,
      'import_fixture_library added the type'
    )

    const missingDevice = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'assign_dmx_universe',
          arguments: { connectionId: 'no-device', universe: 1 },
        },
      },
    })
    const missingDeviceResult = (
      missingDevice.json as { result?: { isError?: boolean } }
    ).result
    assert(
      missingDeviceResult?.isError === true,
      'assign_dmx_universe rejects an unknown device'
    )
    mock.state.control.device.connectionSettings.dmxUniverseByDevice['no-device'] = 1
    const clearedDevice = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'assign_dmx_universe',
          arguments: { connectionId: 'no-device', universe: 0 },
        },
      },
    })
    const clearedDeviceResult = (
      clearedDevice.json as { result?: { isError?: boolean } }
    ).result
    assert(
      clearedDeviceResult?.isError !== true,
      'assign_dmx_universe can clear a stale assignment'
    )
    assert(
      mock.state.control.device.connectionSettings.dmxUniverseByDevice[
        'no-device'
      ] === undefined,
      'stale DMX assignment was removed'
    )

    const added = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'add_fixture',
          arguments: {
            typeId: 'par-1',
            channel: 1,
            universe: 1,
            name: 'Stage Par',
            x: 0.25,
            y: 0.75,
          },
        },
      },
    })
    const addedResult = (
      added.json as { result?: { content?: { text?: string }[]; isError?: boolean } }
    ).result
    assert(addedResult?.isError !== true, `add_fixture succeeds: ${addedResult?.content?.[0]?.text ?? ''}`)
    assert(mock.state.dmx.universe.length === 1, 'add_fixture patched a fixture')
    assert(mock.state.dmx.universe[0]?.ch === 1, 'patched fixture start channel')
    assert(mock.state.dmx.universe[0]?.name === 'Stage Par', 'patched fixture name')

    const moved = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'set_fixture_position',
          arguments: { name: 'Stage Par', x: 0.1, y: 0.2 },
        },
      },
    })
    const movedResult = (
      moved.json as { result?: { isError?: boolean } }
    ).result
    assert(movedResult?.isError !== true, 'set_fixture_position succeeds')
    assert(mock.state.dmx.universe[0]?.window.x?.pos === 0.1, 'fixture x updated')

    const stage = await request({
      port,
      headers: {
        Authorization: `Bearer ${pin}`,
        'Mcp-Session-Id': sessionId,
      },
      body: {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'set_stage',
          arguments: { widthFt: 32, depthFt: 20 },
        },
      },
    })
    const stageResult = (stage.json as { result?: { isError?: boolean } }).result
    assert(stageResult?.isError !== true, 'set_stage succeeds')
    assert(mock.state.dmx.stage.widthFt === 32, 'stage width updated')

    // eslint-disable-next-line no-console
    console.log('mcp-control-selftest: ok')
  } finally {
    await server.stop()
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
