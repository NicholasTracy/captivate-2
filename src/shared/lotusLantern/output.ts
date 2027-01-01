import { getBaseColorsFromHsv } from '../baseColors'
import { effectiveMasterForFixture } from '../groupIntensity'
import type { GroupIntensityMap } from '../groupIntensity'
import { getParam, type Params } from '../params'
import type { SplitScene_t } from '../Scenes'
import {
  LOTUS_LANTERN_BRIGHTNESS_MAX,
  lotusLanternBrightnessFrame,
  lotusLanternColorFrame,
  lotusLanternPatternFrame,
  lotusLanternPatternSpeedFrame,
  lotusLanternPowerFrame,
} from './protocol'
import {
  lotusLanternToyAssignedGroup,
  lotusLanternToyMatchesSceneGroups,
  type LotusLanternGroup,
  type LotusLanternState,
  type LotusLanternToy,
} from './state'

export interface LotusLanternSplitLayer {
  splitIndex: number
  params: Params
}

export interface LotusLanternToyOutput {
  toyId: string
  deviceId: string
  name: string
  groups: string[]
  red: number
  green: number
  blue: number
  brightness: number
  patternId: number | null
  patternSpeed: number
  powerOn: boolean
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/**
 * Resolve split layers that target this toy. Unlike WLED, there is no
 * fallback to split 0: toys follow assigned splits only.
 */
export function resolveLotusLanternSplitLayers(
  toyGroups: readonly string[],
  splitScenes: readonly SplitScene_t[],
  splitStates: ReadonlyArray<{ outputParams: Params } | undefined>
): LotusLanternSplitLayer[] {
  const matches: LotusLanternSplitLayer[] = []
  const count = Math.min(splitScenes.length, splitStates.length)
  for (let i = 0; i < count; i++) {
    const split = splitScenes[i]
    if (split === undefined) continue
    if (!lotusLanternToyMatchesSceneGroups(toyGroups, split.groups ?? {})) {
      continue
    }
    const params = splitStates[i]?.outputParams
    if (params !== undefined) {
      matches.push({ splitIndex: i, params })
    }
  }
  return matches
}

function mixSplitColorBrightness(layers: readonly LotusLanternSplitLayer[]): {
  hue: number
  saturation: number
  brightness: number
} {
  if (layers.length === 0) {
    return { hue: 0, saturation: 0, brightness: 0 }
  }
  // Later matching splits overlay earlier ones, same as typical split stacking
  // for a whole-toy (non-pixel) target. Location / stage-map params are ignored.
  let hue = 0
  let saturation = 0
  let brightness = 0
  for (const layer of layers) {
    hue = getParam(layer.params, 'hue')
    saturation = getParam(layer.params, 'saturation')
    brightness = getParam(layer.params, 'brightness')
  }
  return {
    hue: clamp01(hue),
    saturation: clamp01(saturation),
    brightness: clamp01(brightness),
  }
}

function groupForToy(
  toy: LotusLanternToy,
  groups: readonly LotusLanternGroup[]
): LotusLanternGroup | undefined {
  const assigned = lotusLanternToyAssignedGroup(toy.groups)
  return (
    groups.find((group) => group.name.toLowerCase() === assigned.toLowerCase()) ??
    groups.find((group) =>
      toy.groups.some((name) => name.toLowerCase() === group.name.toLowerCase())
    ) ??
    groups[0]
  )
}

export function computeLotusLanternToyOutput(opts: {
  toy: LotusLanternToy
  state: LotusLanternState
  splitScenes: readonly SplitScene_t[]
  splitStates: ReadonlyArray<{ outputParams: Params } | undefined>
  master: number
  blackout: boolean
  groupIntensity?: GroupIntensityMap
}): LotusLanternToyOutput {
  const layers = resolveLotusLanternSplitLayers(
    opts.toy.groups,
    opts.splitScenes,
    opts.splitStates
  )
  const mixed = mixSplitColorBrightness(layers)
  const master = effectiveMasterForFixture(
    opts.master,
    opts.toy.groups,
    opts.groupIntensity
  )
  const level = opts.blackout ? 0 : clamp01(mixed.brightness) * clamp01(master)
  const colors = getBaseColorsFromHsv(mixed.hue, mixed.saturation, 1)
  const group = groupForToy(opts.toy, opts.state.groups)
  const brightness = Math.round(level * LOTUS_LANTERN_BRIGHTNESS_MAX)
  return {
    toyId: opts.toy.id,
    deviceId: opts.toy.deviceId,
    name: opts.toy.name,
    groups: [...opts.toy.groups],
    red: Math.round(clamp01(colors.red) * 255),
    green: Math.round(clamp01(colors.green) * 255),
    blue: Math.round(clamp01(colors.blue) * 255),
    brightness,
    patternId: group?.patternId ?? null,
    patternSpeed: group?.patternSpeed ?? 50,
    powerOn: brightness > 0,
  }
}

export function computeLotusLanternOutputs(opts: {
  state: LotusLanternState
  splitScenes: readonly SplitScene_t[]
  splitStates: ReadonlyArray<{ outputParams: Params } | undefined>
  master: number
  blackout: boolean
  groupIntensity?: GroupIntensityMap
}): LotusLanternToyOutput[] {
  return opts.state.toys.map((toy) =>
    computeLotusLanternToyOutput({
      toy,
      state: opts.state,
      splitScenes: opts.splitScenes,
      splitStates: opts.splitStates,
      master: opts.master,
      blackout: opts.blackout,
      groupIntensity: opts.groupIntensity,
    })
  )
}

export function lotusLanternOutputFrames(
  output: LotusLanternToyOutput
): Uint8Array[] {
  const frames: Uint8Array[] = [lotusLanternPowerFrame(output.powerOn)]
  if (!output.powerOn) {
    frames.push(lotusLanternBrightnessFrame(0))
    frames.push(lotusLanternColorFrame(0, 0, 0))
    return frames
  }
  frames.push(lotusLanternBrightnessFrame(output.brightness))
  if (output.patternId !== null) {
    frames.push(lotusLanternPatternFrame(output.patternId))
    frames.push(lotusLanternPatternSpeedFrame(output.patternSpeed))
  } else {
    frames.push(lotusLanternColorFrame(output.red, output.green, output.blue))
  }
  return frames
}

export function lotusLanternOutputSignature(output: LotusLanternToyOutput): string {
  return [
    output.powerOn ? 1 : 0,
    output.red,
    output.green,
    output.blue,
    output.brightness,
    output.patternId ?? 'scene',
    output.patternSpeed,
  ].join(':')
}

/** Sync copies one group's current look onto every toy in that group. */
export function lotusLanternGroupMemberOutputs(
  outputs: readonly LotusLanternToyOutput[],
  groupName: string
): LotusLanternToyOutput[] {
  const needle = groupName.trim().toLowerCase()
  return outputs.filter((output) =>
    output.groups.some((group) => group.trim().toLowerCase() === needle)
  )
}
