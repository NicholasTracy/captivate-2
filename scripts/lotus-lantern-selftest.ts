/**
 * Lotus Lantern protocol, grouping, and split-output checks (no hardware).
 * Run: npx ts-node --transpile-only scripts/lotus-lantern-selftest.ts
 */
import {
  encryptLotusLanternFrame,
  lotusLanternBrightnessFrame,
  lotusLanternColorFrame,
  lotusLanternFrameHex,
  lotusLanternNameLooksSupported,
  lotusLanternNameNeedsEncryption,
  lotusLanternPatternFrame,
  lotusLanternPowerFrame,
  LOTUS_LANTERN_PATTERNS,
  prepareLotusLanternWrite,
} from '../src/shared/lotusLantern/protocol'
import {
  createLotusLanternToy,
  initLotusLanternState,
  LOTUS_LANTERN_GROUP_NAME,
  lotusLanternAutoSplitNeedsDedication,
  lotusLanternToyAssignedGroup,
  lotusLanternToyGroupsForAssignment,
  lotusLanternToyMatchesSceneGroups,
  normalizeLotusLanternState,
} from '../src/shared/lotusLantern/state'
import {
  computeLotusLanternOutputs,
  lotusLanternGroupMemberOutputs,
  lotusLanternOutputFrames,
  resolveLotusLanternSplitLayers,
} from '../src/shared/lotusLantern/output'
import {
  MockLotusLanternTransport,
  writeLotusLanternFrames,
} from '../src/shared/lotusLantern/transport'
import type { SplitScene_t } from '../src/shared/Scenes'
import { initRandomizerOptions } from '../src/shared/randomizer'
import { initChaseOptions } from '../src/shared/chase'
import { initColorOrganOptions } from '../src/shared/colorOrgan'

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(message)
}

function hex(bytes: Uint8Array) {
  return lotusLanternFrameHex(bytes)
}

function testProtocolFrames() {
  assert(
    hex(lotusLanternPowerFrame(true)) === '7e 04 04 01 00 01 ff 00 ef',
    'power on frame'
  )
  assert(
    hex(lotusLanternPowerFrame(false)) === '7e 04 04 00 00 00 ff 00 ef',
    'power off frame'
  )
  assert(
    hex(lotusLanternColorFrame(255, 16, 0)) === '7e 07 05 03 ff 10 00 10 ef',
    'color frame'
  )
  assert(
    hex(lotusLanternBrightnessFrame(40)) === '7e 04 01 28 ff ff ff 00 ef',
    'brightness frame uses 0-100 scale'
  )
  assert(
    hex(lotusLanternPatternFrame(0)) === '7e 05 03 80 03 ff ff 00 ef',
    'pattern 0 is sent as 0x80'
  )
  assert(LOTUS_LANTERN_PATTERNS.length === 22, '22 documented patterns')
}

function testDiscoveryNames() {
  assert(lotusLanternNameLooksSupported('ELK-BLEDOM'), 'ELK- prefix')
  assert(lotusLanternNameLooksSupported('XSL-12'), 'XSL- prefix')
  assert(lotusLanternNameLooksSupported('Lotus Poi'), 'Lotus in name')
  assert(!lotusLanternNameLooksSupported('Hue Go'), 'unrelated name rejected')
  assert(lotusLanternNameNeedsEncryption('ELK-*BLE'), 'encrypted marker')
  assert(!lotusLanternNameNeedsEncryption('ELK-BLEDOM'), 'plain ELK name')
}

function testEncryption() {
  const plain = lotusLanternPowerFrame(true)
  const rnd = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  const encrypted = encryptLotusLanternFrame(plain, rnd)
  assert(encrypted.length === 21, 'encrypted writes are 21 bytes')
  const prepared = prepareLotusLanternWrite(plain, 'ELK-*toy', rnd)
  assert(prepared.length === 21, 'encrypted device uses cipher')
  const plainPrepared = prepareLotusLanternWrite(plain, 'ELK-BLEDOM', rnd)
  assert(plainPrepared.length === 9, 'plain device stays 9 bytes')
}

function testGroupingAndMatching() {
  const state = normalizeLotusLanternState({
    toys: [
      {
        id: 'a',
        deviceId: 'dev-a',
        name: 'ELK-A',
        groups: ['Lotus Lantern', 'Left Poi'],
      },
      {
        id: 'b',
        deviceId: 'dev-b',
        name: 'ELK-B',
        groups: ['Right Poi'],
      },
    ],
    groups: [{ name: 'Left Poi', patternId: 3, patternSpeed: 20 }],
  })
  assert(state.toys.length === 2, 'two toys kept')
  assert(
    state.toys[1]!.groups.includes(LOTUS_LANTERN_GROUP_NAME),
    'default Lotus Lantern group is kept on every toy'
  )
  assert(
    lotusLanternToyMatchesSceneGroups(state.toys[0]!.groups, {
      'Left Poi': true,
    }),
    'toy matches assigned group'
  )
  assert(
    !lotusLanternToyMatchesSceneGroups(state.toys[0]!.groups, { All: true }),
    'toys do not follow virtual All'
  )
  assert(
    !lotusLanternToyMatchesSceneGroups(state.toys[0]!.groups, {}),
    'empty All-style split does not drive toys'
  )
  assert(
    !lotusLanternToyMatchesSceneGroups(state.toys[1]!.groups, {
      'Left Poi': true,
    }),
    'other group stays independent'
  )
  assert(
    lotusLanternToyAssignedGroup(state.toys[0]!.groups) === 'Left Poi',
    'Lotus Lantern page assignment shows the extra group, not the default'
  )
  assert(
    lotusLanternToyAssignedGroup(state.toys[1]!.groups) === 'Right Poi',
    'default Lotus Lantern membership does not hide Right Poi'
  )
  assert(
    lotusLanternToyGroupsForAssignment('Left Poi').includes('Left Poi'),
    'assignment keeps the extra group'
  )
  assert(
    lotusLanternAutoSplitNeedsDedication({
      All: true,
      [LOTUS_LANTERN_GROUP_NAME]: true,
    }),
    'auto split that still includes All needs dedication'
  )
  assert(
    !lotusLanternAutoSplitNeedsDedication({
      [LOTUS_LANTERN_GROUP_NAME]: true,
    }),
    'dedicated Lotus Lantern split is already isolated'
  )
}

function split(groups: SplitScene_t['groups']): SplitScene_t {
  return {
    baseParams: {},
    randomizer: initRandomizerOptions(),
    chase: initChaseOptions(),
    colorOrgan: initColorOrganOptions(),
    groups,
  }
}

function testSplitOutputIgnoresLocation() {
  const toy = createLotusLanternToy({
    deviceId: 'dev-a',
    name: 'ELK-A',
    groups: [LOTUS_LANTERN_GROUP_NAME],
  })
  const state = normalizeLotusLanternState({
    toys: [toy],
    groups: initLotusLanternState().groups,
  })
  const splitScenes = [
    split({ All: true }),
    split({ [LOTUS_LANTERN_GROUP_NAME]: true }),
  ]
  const splitStates = [
    {
      outputParams: {
        hue: 0,
        saturation: 1,
        brightness: 1,
        xAxis: 0.1,
        yAxis: 0.9,
        visStageMapMix: 1,
      },
    },
    {
      outputParams: {
        hue: 0.66,
        saturation: 1,
        brightness: 0.5,
        xAxis: 0.8,
        yAxis: 0.2,
        visStageMapMix: 1,
      },
    },
  ]
  const layers = resolveLotusLanternSplitLayers(
    toy.groups,
    splitScenes,
    splitStates
  )
  assert(layers.length === 1 && layers[0]!.splitIndex === 1, 'only assigned split')

  const [output] = computeLotusLanternOutputs({
    state,
    splitScenes,
    splitStates,
    master: 1,
    blackout: false,
  })
  assert(output !== undefined, 'output exists')
  assert(output!.brightness === 50, 'brightness comes from assigned split only')
  assert(output!.blue > output!.red, 'hue 0.66 is blue-ish, not All-split red')
  assert(output!.patternId === null, 'scene color mode by default')

  const grouped = normalizeLotusLanternState({
    toys: [
      {
        id: 'a',
        deviceId: 'dev-a',
        name: 'ELK-A',
        groups: lotusLanternToyGroupsForAssignment('Left Poi'),
      },
    ],
    groups: [
      { name: LOTUS_LANTERN_GROUP_NAME, patternId: null, patternSpeed: 50 },
      { name: 'Left Poi', patternId: 3, patternSpeed: 20 },
    ],
  })
  const groupedOutput = computeLotusLanternOutputs({
    state: grouped,
    splitScenes,
    splitStates,
    master: 1,
    blackout: false,
  })[0]!
  assert(groupedOutput.patternId === 3, 'assigned extra group supplies the pattern')
  assert(groupedOutput.patternSpeed === 20, 'assigned extra group supplies pattern speed')

  const dark = computeLotusLanternOutputs({
    state,
    splitScenes: [split({ All: true })],
    splitStates: [
      { outputParams: { hue: 0, saturation: 1, brightness: 1 } },
    ],
    master: 1,
    blackout: false,
  })[0]!
  assert(dark.brightness === 0 && dark.powerOn === false, 'All split does not light toys')
}

async function testMockTransportAndGroupSync() {
  const transport = new MockLotusLanternTransport()
  transport.connect('dev-a')
  transport.connect('dev-b')
  const frames = lotusLanternOutputFrames({
    toyId: 'a',
    deviceId: 'dev-a',
    name: 'ELK-A',
    groups: [LOTUS_LANTERN_GROUP_NAME],
    red: 0,
    green: 0,
    blue: 255,
    brightness: 80,
    patternId: null,
    patternSpeed: 50,
    powerOn: true,
  })
  await writeLotusLanternFrames({
    transport,
    deviceId: 'dev-a',
    deviceName: 'ELK-A',
    frames,
    gapMs: 0,
  })
  await writeLotusLanternFrames({
    transport,
    deviceId: 'dev-b',
    deviceName: 'ELK-B',
    frames,
    gapMs: 0,
  })
  assert(transport.writes.length === frames.length * 2, 'both group members received frames')
  const members = lotusLanternGroupMemberOutputs(
    [
      {
        toyId: 'a',
        deviceId: 'dev-a',
        name: 'A',
        groups: [LOTUS_LANTERN_GROUP_NAME],
        red: 1,
        green: 2,
        blue: 3,
        brightness: 10,
        patternId: 2,
        patternSpeed: 40,
        powerOn: true,
      },
      {
        toyId: 'b',
        deviceId: 'dev-b',
        name: 'B',
        groups: ['Other'],
        red: 0,
        green: 0,
        blue: 0,
        brightness: 0,
        patternId: null,
        patternSpeed: 50,
        powerOn: false,
      },
    ],
    LOTUS_LANTERN_GROUP_NAME
  )
  assert(members.length === 1 && members[0]!.toyId === 'a', 'sync targets one group')
}

async function main() {
  testProtocolFrames()
  testDiscoveryNames()
  testEncryption()
  testGroupingAndMatching()
  testSplitOutputIgnoresLocation()
  await testMockTransportAndGroupSync()
  console.log('lotus-lantern-selftest: ok')
}

void main()
