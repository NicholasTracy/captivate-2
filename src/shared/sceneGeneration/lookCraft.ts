import type {
  ColorOrganFixtureLayout,
  ColorOrganOptions,
} from '../colorOrgan'
import type { Params } from '../params'
import type { SeededRng } from './rng'

/**
 * Professional look craft for scene generation.
 *
 * Console programmers build looks as intentional cues — one job per look,
 * a tight color family, and few competing drivers — not stacked randomness.
 */

export type LookFamily =
  | 'cool'
  | 'warm'
  | 'magenta'
  | 'amber'
  | 'cyan'
  | 'lime'
  | 'red'
  | 'violet'

/** Center hues for common stage palettes (0–1 wheel). */
export const LOOK_FAMILY_HUE: Record<LookFamily, number> = {
  cool: 0.58,
  warm: 0.07,
  magenta: 0.86,
  amber: 0.1,
  cyan: 0.48,
  lime: 0.3,
  red: 0.0,
  violet: 0.75,
}

/** Tiny variance so seeds differ without leaving the family. */
export function paletteHue(
  rng: SeededRng,
  family: LookFamily,
  spread = 0.03
): number {
  const base = LOOK_FAMILY_HUE[family]
  return wrapHue(base + rng.float(-spread, spread))
}

export function wrapHue(hue: number): number {
  return ((hue % 1) + 1) % 1
}

/** Analogous / complementary partner within a controlled offset. */
export function hueShift(hue: number, amount: number): number {
  return wrapHue(hue + amount)
}

export type WashIntent = 'dim' | 'wash' | 'groove' | 'accent' | 'peak'

/** Base levels by look intent — mimics how LDs set intensity architecture. */
export function washLevels(
  intent: WashIntent,
  epicness: number
): { brightness: number; saturation: number; width: number } {
  switch (intent) {
    case 'dim':
      return {
        brightness: 0.18 + epicness * 0.06,
        saturation: 0.42,
        width: 0.92,
      }
    case 'wash':
      return {
        brightness: 0.3 + epicness * 0.08,
        saturation: 0.58,
        width: 0.88,
      }
    case 'groove':
      return {
        brightness: 0.26 + epicness * 0.08,
        saturation: 0.72,
        width: 0.78,
      }
    case 'accent':
      return {
        brightness: 0.22 + epicness * 0.1,
        saturation: 0.85,
        width: 0.55,
      }
    case 'peak':
      return {
        brightness: 0.16 + epicness * 0.08,
        saturation: 0.95,
        width: 0.62,
      }
  }
}

/**
 * Full-stage Z window (stage-edge reference). Keeps depth pads present so
 * Auto Generate scenes work with Enable Z Depth / placementDepth.
 */
export function fullStageDepthParams(patch: Params = {}): Params {
  return {
    z: 0,
    depth: 1,
    zCenterReference: 0,
    ...patch,
  }
}

/**
 * Intentional mover wheel craft — open → patterned gobo → prism on peaks.
 * Values are 0–1 map indices (not random soup).
 */
export function moverWheelParams(
  epicness: number,
  options: { gobo?: boolean; prism?: boolean } = {}
): Params {
  const patch: Params = {}
  if (options.gobo === true) {
    if (epicness < 0.35) {
      patch.gobo = 0
    } else if (epicness < 0.55) {
      patch.gobo = 0.28
    } else if (epicness < 0.75) {
      patch.gobo = 0.55
    } else {
      patch.gobo = 0.72
    }
  }
  if (options.prism === true) {
    // Prism as a peak accent only — calm looks stay clean beams.
    patch.prism = epicness >= 0.62 ? 0.55 : 0
  }
  return patch
}

export function washParams(
  hue: number,
  intent: WashIntent,
  epicness: number,
  patch: Params = {}
): Params {
  const levels = washLevels(intent, epicness)
  return {
    hue,
    saturation: levels.saturation,
    brightness: levels.brightness,
    x: 0.5,
    y: 0.5,
    width: levels.width,
    height: 1,
    positionFeather: 0.06,
    ...fullStageDepthParams(),
    ...patch,
  }
}

/** Hex colors around a look family — intentional gradient, not rainbow soup. */
export function colorOrganPaletteForFamily(
  family: LookFamily,
  bandCount = 5
): string[] {
  const center = LOOK_FAMILY_HUE[family]
  const n = Math.max(2, Math.min(8, Math.round(bandCount)))
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const t = n <= 1 ? 0.5 : i / (n - 1)
    // Fan ±0.14 around family center for a readable analogous strip.
    const hue = wrapHue(center + (t - 0.5) * 0.28)
    const sat = 0.62 + Math.abs(t - 0.5) * 0.25
    const light = 0.48 + (1 - Math.abs(t - 0.5) * 2) * 0.1
    out.push(hslToHex(hue, sat, light))
  }
  return out
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 1) + 1) % 1
  const sat = Math.min(1, Math.max(0, s))
  const lit = Math.min(1, Math.max(0, l))
  const a = sat * Math.min(lit, 1 - lit)
  const f = (n: number) => {
    const k = (n + hue * 12) % 12
    const color = lit - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
    return Math.round(Math.min(1, Math.max(0, color)) * 255)
  }
  const r = f(0)
  const g = f(8)
  const b = f(4)
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

export type ColorOrganCraftIntent =
  | 'wash'
  | 'drift'
  | 'audio'
  | 'energy'
  | 'spatial'
  | 'peak'

/**
 * Arm Color Organ as a look driver: family palette + mix amount.
 * Organ only shifts hue — intensity stays on brightness LFOs.
 */
export function colorOrganCraft(
  family: LookFamily,
  intent: ColorOrganCraftIntent,
  options: {
    layout?: ColorOrganFixtureLayout
    bandCount?: number
  } = {}
): { options: ColorOrganOptions; mix: number } {
  const layout = options.layout ?? 'left-to-right'
  const bands =
    options.bandCount ??
    (intent === 'drift' || intent === 'spatial' ? 6 : intent === 'peak' ? 4 : 5)
  const colors = colorOrganPaletteForFamily(family, bands)
  switch (intent) {
    case 'wash':
      return {
        options: {
          colors,
          positionShift: 0.35,
          decay: 0.55,
          fixtureLayout: layout,
        },
        mix: 0.38,
      }
    case 'drift':
      return {
        options: {
          colors,
          positionShift: 0.72,
          decay: 0.48,
          fixtureLayout: layout,
        },
        mix: 0.62,
      }
    case 'audio':
      return {
        options: {
          colors,
          positionShift: 0.55,
          decay: 0.4,
          fixtureLayout: layout,
        },
        mix: 0.48,
      }
    case 'energy':
      return {
        options: {
          colors,
          positionShift: 0.68,
          decay: 0.35,
          fixtureLayout: layout,
        },
        mix: 0.55,
      }
    case 'spatial':
      return {
        options: {
          colors,
          positionShift: 0.5,
          decay: 0.5,
          fixtureLayout: options.layout ?? 'center-out',
        },
        mix: 0.52,
      }
    case 'peak':
      return {
        options: {
          colors,
          positionShift: 0.8,
          decay: 0.28,
          fixtureLayout: layout,
        },
        mix: 0.42,
      }
  }
}

/**
 * Intentional parked mover poses — never “straight up only”.
 * Used when movers are present but not the featured motion of the look.
 */
export type MoverParkPoseId =
  | 'crowd_floor'
  | 'dance_floor'
  | 'stage_fan'
  | 'cross_stage'
  | 'upstage_glow'
  | 'stage_left'
  | 'stage_right'

export type MoverParkPose = {
  label: string
  params: Params
}

export const MOVER_PARK_POSES: Record<MoverParkPoseId, MoverParkPose> = {
  crowd_floor: {
    label: 'crowd floor',
    params: {
      xAxis: 0.5,
      yAxis: 0.2,
      moverMode: 0,
      moverSpread: 0,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
  dance_floor: {
    label: 'dance floor',
    params: {
      xAxis: 0.5,
      yAxis: 0.14,
      moverMode: 1,
      moverSpread: 0.38,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
  stage_fan: {
    label: 'stage fan',
    params: {
      xAxis: 0.5,
      yAxis: 0.4,
      moverMode: 1,
      moverSpread: 0.58,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
  cross_stage: {
    label: 'cross stage',
    params: {
      xAxis: 0.5,
      yAxis: 0.36,
      moverMode: 2,
      moverSpread: 0,
      moverMirrorX: 1,
      moverMirrorY: 0,
    },
  },
  upstage_glow: {
    label: 'upstage',
    params: {
      xAxis: 0.5,
      yAxis: 0.74,
      moverMode: 0,
      moverSpread: 0,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
  stage_left: {
    label: 'stage left',
    params: {
      xAxis: 0.26,
      yAxis: 0.38,
      moverMode: 0,
      moverSpread: 0,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
  stage_right: {
    label: 'stage right',
    params: {
      xAxis: 0.74,
      yAxis: 0.38,
      moverMode: 0,
      moverSpread: 0,
      moverMirrorX: 0,
      moverMirrorY: 0,
    },
  },
}

const PARK_POSE_CYCLE: MoverParkPoseId[] = [
  'crowd_floor',
  'stage_fan',
  'cross_stage',
  'dance_floor',
  'upstage_glow',
  'stage_left',
  'stage_right',
  'stage_fan',
]

export function parkPoseForSceneIndex(index: number): MoverParkPoseId {
  return PARK_POSE_CYCLE[Math.abs(index) % PARK_POSE_CYCLE.length]!
}

/** Pick a family for a ladder rung so adjacent looks don't all share one hue. */
export function familyForLadderIndex(index: number): LookFamily {
  const cycle: LookFamily[] = [
    'cool',
    'warm',
    'amber',
    'cool',
    'cyan',
    'magenta',
    'lime',
    'red',
    'violet',
    'cool',
    'warm',
    'cyan',
    'magenta',
    'amber',
    'lime',
    'red',
    'cool',
    'cyan',
    'warm',
    'magenta',
    'violet',
    'lime',
    'red',
    'cool',
    'magenta',
    'warm',
    'cyan',
    'red',
    'violet',
    'magenta',
    'red',
  ]
  return cycle[Math.min(index, cycle.length - 1)] ?? 'cool'
}
