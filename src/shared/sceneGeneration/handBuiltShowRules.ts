/**
 * Hand-built Full Rig show rules, applied to Auto Generate output.
 *
 * Soft washes stay full-stage with no XY/Z wander. Narrow bands either
 * sweep (Sin travel ≥ 0.55) or grow. Chase / zone partitions keep their
 * cells. Movers stay on a dedicated split, aim crowd-side (yAxis ≤ 0.55),
 * and travel on Sin. Color Organ uses the spectrum palette; Audio Energy
 * drives sat and brightness.
 */
import { LfoShape } from '../oscillator'
import type { Modulation } from '../params'
import type { LightScene_t, SplitScene_t } from '../Scenes'
import { mkEnergyLfo, mkLfo } from './sceneBuilders'

export const SHOW_ORGAN_COLORS = [
  '#1a5cff',
  '#8a2be2',
  '#f2e14a',
  '#2ec4b6',
  '#ff7a3d',
  '#3dcc62',
] as const

const NARROW = 0.65
const SWEEP_MIN = 0.55
const MOVER_Y_MAX = 0.55
const PAN_AMOUNT_MAX = 0.85
const Z_MOD_MIN = 0.35
const SWEEP_AMOUNT = 0.78

const XY_KEYS = ['x', 'y', 'width', 'height', 'positionFeather'] as const
const Z_KEYS = ['z', 'depth', 'depthFeather', 'zCenterReference'] as const
const SPECIALTY = ['white', 'warmWhite', 'amber', 'uv'] as const
const MOVER_STRIP = [
  'x',
  'y',
  'width',
  'height',
  'positionFeather',
  'z',
  'depth',
  'depthFeather',
  'zCenterReference',
  'hue',
  'saturation',
  'white',
  'warmWhite',
  'amber',
  'uv',
] as const

export type HandBuiltShowRuleOptions = {
  hasMovers?: boolean
  /** One-shots stay sparse: clamp movers / enforce sweeps, do not invent pads. */
  sparse?: boolean
}

function isMoverSplit(split: SplitScene_t): boolean {
  const groups = split.groups ?? {}
  if (groups.Movers === true) return true
  if (groups['Left Mover'] === true || groups['Right Mover'] === true) {
    return true
  }
  return false
}

function isWwOnly(split: SplitScene_t): boolean {
  const groups = split.groups ?? {}
  return groups['Warm White'] === true && groups.RGB !== true
}

function isCwOnly(split: SplitScene_t): boolean {
  const groups = split.groups ?? {}
  return groups['Cool White'] === true && groups.RGB !== true
}

function modAmount(
  scene: LightScene_t,
  splitIndex: number,
  key: string
): number {
  let max = 0
  for (const mod of scene.modulators) {
    const value = mod.splitModulations[splitIndex]?.[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      max = Math.max(max, Math.abs(value))
    }
  }
  return max
}

function stripModKeys(
  scene: LightScene_t,
  splitIndex: number,
  keys: readonly string[]
): void {
  const drop = new Set(keys)
  for (const mod of scene.modulators) {
    const slot = mod.splitModulations[splitIndex]
    if (!slot) continue
    for (const key of drop) {
      delete slot[key]
    }
  }
}

function deleteParams(split: SplitScene_t, keys: readonly string[]): void {
  for (const key of keys) {
    delete split.baseParams[key]
    if (split.modManualAnchors) {
      delete split.modManualAnchors[key]
    }
  }
}

function ensureSplitSlots(scene: LightScene_t): void {
  const n = scene.splitScenes.length
  for (const mod of scene.modulators) {
    while (mod.splitModulations.length < n) {
      mod.splitModulations.push({})
    }
  }
}

function sceneHasOrgan(scene: LightScene_t): boolean {
  return scene.splitScenes.some((split) => {
    if (isMoverSplit(split)) return false
    const mix = split.baseParams.colorOrgan
    return typeof mix === 'number' && mix > 0.02
  })
}

function sceneHasEnergyLfo(scene: LightScene_t): boolean {
  return scene.modulators.some((mod) => mod.lfo.shape === LfoShape.AudioEnergy)
}

function convertWashAxisToSin(scene: LightScene_t, splitIndex: number): void {
  for (const mod of scene.modulators) {
    const slot = mod.splitModulations[splitIndex]
    if (!slot) continue
    const drivesPad =
      (typeof slot.x === 'number' && Math.abs(slot.x) > 0) ||
      (typeof slot.y === 'number' && Math.abs(slot.y) > 0)
    if (
      drivesPad &&
      (mod.lfo.shape === LfoShape.Ramp || mod.lfo.shape === LfoShape.Saw)
    ) {
      mod.lfo.shape = LfoShape.Sin
    }
  }
}

function applyMoverAim(scene: LightScene_t, splitIndex: number): void {
  const split = scene.splitScenes[splitIndex]!
  const bp = split.baseParams
  if (typeof bp.yAxis === 'number' && bp.yAxis > MOVER_Y_MAX) {
    bp.yAxis = 0.42
  }
  const yBase = typeof bp.yAxis === 'number' ? bp.yAxis : 0.34
  const ySwing = modAmount(scene, splitIndex, 'yAxis')
  if (yBase + ySwing > MOVER_Y_MAX && ySwing > 0) {
    const allowed = Math.max(0, MOVER_Y_MAX - yBase)
    for (const mod of scene.modulators) {
      const slot = mod.splitModulations[splitIndex]
      if (!slot || typeof slot.yAxis !== 'number') continue
      const sign = slot.yAxis < 0 ? -1 : 1
      slot.yAxis = sign * Math.min(Math.abs(slot.yAxis), allowed)
    }
  }
  for (const mod of scene.modulators) {
    const slot = mod.splitModulations[splitIndex]
    if (!slot) continue
    const drivesAxis =
      (typeof slot.xAxis === 'number' && Math.abs(slot.xAxis) > 0) ||
      (typeof slot.yAxis === 'number' && Math.abs(slot.yAxis) > 0)
    if (
      drivesAxis &&
      (mod.lfo.shape === LfoShape.Ramp || mod.lfo.shape === LfoShape.Saw)
    ) {
      mod.lfo.shape = LfoShape.Sin
    }
    if (typeof slot.xAxis === 'number' && Math.abs(slot.xAxis) > PAN_AMOUNT_MAX) {
      slot.xAxis = slot.xAxis < 0 ? -PAN_AMOUNT_MAX : PAN_AMOUNT_MAX
    }
  }
}

function ensureAxisSweep(
  scene: LightScene_t,
  splitIndex: number,
  axis: 'x' | 'y'
): void {
  for (const mod of scene.modulators) {
    if (mod.lfo.shape !== LfoShape.Sin) continue
    const slot = mod.splitModulations[splitIndex]
    if (!slot || typeof slot[axis] !== 'number') continue
    if (Math.abs(slot[axis]!) < SWEEP_MIN) {
      slot[axis] = slot[axis]! < 0 ? -SWEEP_AMOUNT : SWEEP_AMOUNT
    }
    return
  }
  const splitMods: Modulation[] = scene.splitScenes.map((_, index) =>
    index === splitIndex ? { [axis]: SWEEP_AMOUNT } : {}
  )
  scene.modulators.push(mkLfo(LfoShape.Sin, 16, splitMods, { phaseShift: 0 }))
}

function applyZPolicy(
  scene: LightScene_t,
  splitIndex: number
): void {
  const split = scene.splitScenes[splitIndex]!
  const bp = split.baseParams
  const depth = typeof bp.depth === 'number' ? bp.depth : 1
  const zTravel = Math.max(
    modAmount(scene, splitIndex, 'z'),
    modAmount(scene, splitIndex, 'depth')
  )
  const intentionalZ = depth < 0.92 && zTravel >= Z_MOD_MIN
  if (intentionalZ) return
  deleteParams(split, Z_KEYS)
  stripModKeys(scene, splitIndex, Z_KEYS)
}

function applyNonMoverPads(
  scene: LightScene_t,
  splitIndex: number,
  spatialPartition: boolean,
  sparse: boolean
): void {
  const split = scene.splitScenes[splitIndex]!
  const bp = split.baseParams
  convertWashAxisToSin(scene, splitIndex)
  if (!sparse) {
    applyZPolicy(scene, splitIndex)
  }

  const width = typeof bp.width === 'number' ? bp.width : 1
  const height = typeof bp.height === 'number' ? bp.height : 1
  const hasWidth = typeof bp.width === 'number'
  const hasHeight = typeof bp.height === 'number'
  const grow =
    modAmount(scene, splitIndex, 'width') > 0.04 ||
    modAmount(scene, splitIndex, 'height') > 0.04
  const xTravel = modAmount(scene, splitIndex, 'x')
  const yTravel = modAmount(scene, splitIndex, 'y')
  const xSweep = xTravel >= SWEEP_MIN
  const ySweep = yTravel >= SWEEP_MIN

  if (spatialPartition) {
    return
  }

  if (hasWidth && width < NARROW && !grow && !xSweep) {
    ensureAxisSweep(scene, splitIndex, 'x')
  }
  if (hasHeight && height < NARROW && !grow && !ySweep) {
    ensureAxisSweep(scene, splitIndex, 'y')
  }

  if (sparse) {
    return
  }

  const growAfter = grow
  const xSweepAfter = modAmount(scene, splitIndex, 'x') >= SWEEP_MIN
  const ySweepAfter = modAmount(scene, splitIndex, 'y') >= SWEEP_MIN
  const keepNarrowX = hasWidth && (bp.width as number) < NARROW && (growAfter || xSweepAfter)
  const keepNarrowY =
    hasHeight && (bp.height as number) < NARROW && (growAfter || ySweepAfter)

  if (!keepNarrowX && !keepNarrowY) {
    if (!hasWidth || (bp.width ?? 1) >= NARROW) {
      bp.x = 0.5
      bp.width = 1
    }
    if (!hasHeight || (bp.height ?? 1) >= 0.95 || (bp.height ?? 1) >= NARROW) {
      bp.y = 0.5
      if ((bp.height ?? 1) >= NARROW) {
        bp.height = 1
      }
    }
    if ((bp.width ?? 1) >= NARROW && (bp.height ?? 1) >= NARROW && !growAfter) {
      stripModKeys(scene, splitIndex, XY_KEYS)
      delete bp.positionFeather
      if (split.modManualAnchors) {
        delete split.modManualAnchors.x
        delete split.modManualAnchors.y
        delete split.modManualAnchors.width
        delete split.modManualAnchors.height
        delete split.modManualAnchors.positionFeather
      }
    }
  } else if (!growAfter && (bp.width ?? 1) >= NARROW) {
    // Keep a real sweep; drop unused size wander on a wide pad.
    if (!xSweepAfter) {
      bp.x = 0.5
      bp.width = 1
      stripModKeys(scene, splitIndex, ['x', 'width'])
    }
  }
}

function applyColorRules(
  scene: LightScene_t,
  split: SplitScene_t,
  splitIndex: number
): void {
  const bp = split.baseParams
  if (isMoverSplit(split)) {
    deleteParams(split, MOVER_STRIP)
    stripModKeys(scene, splitIndex, [
      ...XY_KEYS,
      ...Z_KEYS,
      'hue',
      'saturation',
    ])
    if (typeof bp.colorOrgan === 'number') {
      delete bp.colorOrgan
    }
    return
  }

  if (isWwOnly(split) || isCwOnly(split)) {
    delete bp.hue
    delete bp.saturation
    delete bp.colorOrgan
    return
  }

  const uvScene = scene.name.toLowerCase().includes('uv')
  const organOn =
    typeof bp.colorOrgan === 'number' && bp.colorOrgan > 0.02
  const colorWash =
    typeof bp.hue === 'number' &&
    typeof bp.saturation === 'number' &&
    bp.saturation > 0.18
  if (organOn || colorWash) {
    for (const key of SPECIALTY) {
      if (key === 'uv' && uvScene) continue
      delete bp[key]
    }
  }

  if (organOn) {
    split.colorOrgan = {
      ...split.colorOrgan,
      colors: [...SHOW_ORGAN_COLORS],
    }
    if (typeof bp.saturation === 'number' && bp.saturation > 0.28) {
      bp.saturation = 0.22
    }
    split.modManualAnchors = {
      ...split.modManualAnchors,
      saturation: 'bottom',
      brightness: split.modManualAnchors?.brightness ?? 'bottom',
    }
  }
}

function ensureEnergyMapping(scene: LightScene_t): void {
  if (!sceneHasOrgan(scene)) return
  const mods: Modulation[] = scene.splitScenes.map((split) => {
    if (isMoverSplit(split)) {
      return { brightness: 0.55 }
    }
    if (isWwOnly(split) || isCwOnly(split)) {
      return { brightness: 0.5 }
    }
    return { saturation: 0.88, brightness: 0.72 }
  })
  if (sceneHasEnergyLfo(scene)) {
    for (const mod of scene.modulators) {
      if (mod.lfo.shape !== LfoShape.AudioEnergy) continue
      scene.splitScenes.forEach((split, index) => {
        const slot = mod.splitModulations[index] ?? {}
        if (isMoverSplit(split) || isWwOnly(split) || isCwOnly(split)) {
          if (typeof slot.brightness !== 'number') slot.brightness = 0.5
        } else {
          if (typeof slot.saturation !== 'number') slot.saturation = 0.88
          if (typeof slot.brightness !== 'number') slot.brightness = 0.72
        }
        mod.splitModulations[index] = slot
      })
    }
    return
  }
  scene.modulators.push(mkEnergyLfo(mods, 'med'))
}

/**
 * Enforce Full Rig hand-built look rules on a generated scene or one-shot.
 */
export function applyHandBuiltShowRules(
  scene: LightScene_t,
  options: HandBuiltShowRuleOptions = {}
): LightScene_t {
  const hasMovers = options.hasMovers === true
  const sparse = options.sparse === true
  ensureSplitSlots(scene)

  const washSplits = scene.splitScenes.filter((split) => !isMoverSplit(split))
  const spatialPartition = washSplits.length > 1

  scene.splitScenes.forEach((split, index) => {
    if (hasMovers && !isMoverSplit(split)) {
      split.groups = { ...split.groups, Movers: false }
    }
    applyColorRules(scene, split, index)
    if (isMoverSplit(split)) {
      applyMoverAim(scene, index)
      return
    }
    applyNonMoverPads(scene, index, spatialPartition, sparse)
  })

  if (!sparse) {
    ensureEnergyMapping(scene)
  }
  return scene
}
