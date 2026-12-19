/**
 * Generate impact one-shots for the current rig.
 * Sparse ownership: only params the hit should steal from the active scene.
 */

import { LfoShape } from '../oscillator'
import type { Modulator } from '../modulation'
import type { Params } from '../params'
import type { SplitScene_t } from '../Scenes'
import {
  clampOneShotBeats,
  type OneShot_t,
} from '../oneShots'
import { createSeededRng, type SeededRng } from './rng'
import {
  analyzeRigProfile,
  buildLeftRightZones,
  buildSpatialZonesFromRig,
  type RigProfile,
  type SceneGenerationRigInput,
  type SpatialZone,
} from './rigProfile'
import {
  ALL_GROUPS,
  beatSquare,
  defaultRandomizer,
  mkAudioBand,
  mkLfo,
  mkSplit,
  moverSplit,
  splitModsForCount,
  wigWagFlashMod,
  withStaggeredPhase,
  chaseZoneSplit,
  chaseBrightnessMod,
  chasePeriodBeats,
} from './sceneBuilders'
import { applyHandBuiltShowRules } from './handBuiltShowRules'
import { hueShift, paletteHue } from './lookCraft'
import {
  IMPACT_ONE_SHOT_LOOKS,
  type ImpactLookDef,
  type ImpactLookId,
} from './impactLookCatalog'
import {
  capabilityActive,
  DEFAULT_SCENE_GENERATION_LOOK,
  resolveSceneGenerationCapabilities,
  type SceneGenerationCapabilities,
  type SceneGenerationLookPrefs,
} from './sceneGenerationOptions'

export type GenerateOneShotsOptions = {
  seed?: number | string
  look?: Partial<SceneGenerationLookPrefs>
}

function sparseSplit(
  baseParams: Params,
  options: {
    groups?: SplitScene_t['groups']
    modManualAnchors?: SplitScene_t['modManualAnchors']
    splitModShaping?: SplitScene_t['splitModShaping']
  } = {}
): SplitScene_t {
  return mkSplit(baseParams, defaultRandomizer, options.groups ?? ALL_GROUPS, {
    modManualAnchors: options.modManualAnchors,
    splitModShaping: options.splitModShaping,
  })
}

function finishShot(
  look: ImpactLookDef,
  modulators: Modulator[],
  splitScenes: SplitScene_t[]
): OneShot_t {
  return {
    name: look.name,
    beats: clampOneShotBeats(look.beats),
    epicness: 0,
    autoEnabled: false,
    modulators,
    splitScenes,
    performanceRoutes: {},
  }
}

function lookEligible(
  look: ImpactLookDef,
  caps: SceneGenerationCapabilities
): boolean {
  const needs = look.needs
  if (!needs) return true
  if (needs.strobe && !capabilityActive(caps, 'strobe')) return false
  if (needs.audio && !capabilityActive(caps, 'audio')) return false
  if (needs.spatial && !capabilityActive(caps, 'spatial')) return false
  if (needs.movers && !capabilityActive(caps, 'movers')) return false
  return true
}

function realizeImpactLook(
  look: ImpactLookDef,
  rng: SeededRng,
  profile: RigProfile,
  caps: SceneGenerationCapabilities
): OneShot_t | null {
  if (!lookEligible(look, caps)) return null

  const id: ImpactLookId = look.id
  switch (id) {
    case 'strobe_burst': {
      return finishShot(
        look,
        [beatSquare([{ brightness: 1 }], 1, { squareDuty: 0.12 })],
        [
          sparseSplit(
            { brightness: 0.08, strobe: 0.62 },
            { modManualAnchors: { brightness: 'bottom' } }
          ),
        ]
      )
    }
    case 'peak_strobe': {
      return finishShot(
        look,
        [beatSquare([{ brightness: 1 }], 1, { squareDuty: 0.08 })],
        [
          sparseSplit(
            { brightness: 0.05, strobe: 0.78 },
            { modManualAnchors: { brightness: 'bottom' } }
          ),
        ]
      )
    }
    case 'white_hit': {
      return finishShot(
        look,
        [beatSquare([{ brightness: 1 }], 1, { squareDuty: 0.18 })],
        [
          sparseSplit(
            { brightness: 0.12, saturation: 0.05, white: 0.85 },
            { modManualAnchors: { brightness: 'bottom', white: 'bottom' } }
          ),
        ]
      )
    }
    case 'open_flash': {
      return finishShot(
        look,
        [beatSquare([{ brightness: 1 }], 1, { squareDuty: 0.22 })],
        [
          sparseSplit(
            { brightness: 0.15 },
            { modManualAnchors: { brightness: 'bottom' } }
          ),
        ]
      )
    }
    case 'blackout_punch': {
      // Own brightness at 0 — no LFO needed; solid blackout for the window.
      return finishShot(look, [mkLfo(LfoShape.Sin, 1, [{}])], [
        sparseSplit({ brightness: 0 }),
      ])
    }
    case 'color_bang': {
      const hue = paletteHue(rng, 'magenta')
      return finishShot(
        look,
        [
          beatSquare([{ brightness: 0.95 }], 1, { squareDuty: 0.2 }),
          mkLfo(LfoShape.Sin, 2, [{ hue: 0.08 }], { phaseShift: 0.1 }),
        ],
        [
          sparseSplit(
            {
              hue,
              saturation: 0.95,
              brightness: 0.18,
            },
            {
              modManualAnchors: {
                brightness: 'bottom',
                hue: 'center',
                saturation: 'bottom',
              },
            }
          ),
        ]
      )
    }
    case 'kick_flash': {
      return finishShot(
        look,
        [
          mkAudioBand([{ brightness: 0.95 }], 'kick', {
            audioMax: 0.55,
            audioAttack: 0.9,
          }),
        ],
        [
          sparseSplit(
            { brightness: 0.06 },
            { modManualAnchors: { brightness: 'bottom' } }
          ),
        ]
      )
    }
    case 'iris_punch': {
      return finishShot(
        look,
        [
          mkLfo(LfoShape.Sin, 2, [{ width: 0.85, height: 0.85 }], {
            phaseShift: 0,
          }),
          beatSquare([{ brightness: 0.7 }], 1, { squareDuty: 0.2 }),
        ],
        [
          sparseSplit(
            {
              x: 0.5,
              y: 0.5,
              width: 0.12,
              height: 0.12,
              brightness: 0.2,
              positionFeather: 0.05,
            },
            {
              modManualAnchors: {
                width: 'bottom',
                height: 'bottom',
                brightness: 'bottom',
              },
            }
          ),
        ]
      )
    }
    case 'position_slam': {
      return finishShot(
        look,
        [
          mkLfo(LfoShape.Sin, 2, [{ x: 0.78 }], { phaseShift: 0 }),
          beatSquare([{ brightness: 0.65 }], 1, { squareDuty: 0.18 }),
        ],
        [
          sparseSplit(
            {
              x: 0.15,
              y: 0.5,
              width: 0.35,
              height: 0.7,
              brightness: 0.22,
              positionFeather: 0.04,
            },
            {
              modManualAnchors: {
                x: 'center',
                brightness: 'bottom',
              },
            }
          ),
        ]
      )
    }
    case 'bar_sweep_hit': {
      return finishShot(
        look,
        [
          mkLfo(LfoShape.Sin, 4, [{ x: 0.78 }], { phaseShift: 0 }),
          mkLfo(LfoShape.Sin, 2, [{ brightness: 0.35 }]),
        ],
        [
          sparseSplit(
            {
              x: 0.5,
              y: 0.5,
              width: 0.18,
              height: 0.92,
              brightness: 0.45,
              saturation: 0.85,
              hue: paletteHue(rng, 'cyan'),
              positionFeather: 0.03,
            },
            {
              modManualAnchors: {
                x: 'center',
                brightness: 'bottom',
              },
            }
          ),
        ]
      )
    }
    case 'chase_burst': {
      const strips = profile.fixtureCount >= 8 ? 4 : 3
      const zones = buildSpatialZonesFromRig(profile, strips, 1)
      const n = Math.max(2, zones.length)
      const period = chasePeriodBeats(n, 0.5)
      return finishShot(
        look,
        [chaseBrightnessMod(n, period, 0.98)],
        withStaggeredPhase(
          zones.map((zone: SpatialZone) =>
            chaseZoneSplit(
              zone,
              paletteHue(rng, 'red'),
              {
                saturation: 0.8,
                brightness: 0,
                width: zone.width,
                height: zone.height,
              },
              zone.groupName
            )
          ),
          { beatsPerStep: 0.5, direction: 'forward' }
        )
      )
    }
    case 'wigwag_hit': {
      const [left, right] = buildLeftRightZones(profile)
      const zones = [left, right]
      const hue = paletteHue(rng, 'lime')
      return finishShot(
        look,
        [
          wigWagFlashMod(2, 0.95, {
            period: 2,
            parity: 0,
            sinePeakWidth: 0.12,
          }),
          wigWagFlashMod(2, 0.95, {
            period: 2,
            parity: 1,
            phaseShift: 0.5,
            sinePeakWidth: 0.12,
          }),
        ],
        zones.map((zone, index) =>
          sparseSplit(
            {
              hue: hueShift(hue, index * 0.06),
              saturation: 0.85,
              brightness: 0.06,
              x: zone.x,
              y: zone.y,
              width: zone.width,
              height: zone.height,
            },
            {
              groups: zone.groupName
                ? { [zone.groupName]: true }
                : ALL_GROUPS,
              modManualAnchors: { brightness: 'bottom' },
            }
          )
        )
      )
    }
    case 'mover_swoop': {
      const split = moverSplit(0.75, { brightness: 0.12, saturation: 0.8 }, {
        modManualAnchors: {
          brightness: 'bottom',
          xAxis: 'center',
          yAxis: 'center',
        },
        capabilities: caps,
      })
      return finishShot(
        look,
        [
          mkLfo(LfoShape.Sin, 4, splitModsForCount(1, () => ({ xAxis: 0.55 })), {
            phaseShift: 0,
          }),
          mkLfo(LfoShape.Sin, 2, splitModsForCount(1, () => ({ yAxis: 0.4 })), {
            phaseShift: 0.25,
          }),
          beatSquare(splitModsForCount(1, () => ({ brightness: 0.55 })), 1, {
            squareDuty: 0.2,
          }),
        ],
        [split]
      )
    }
    case 'mover_mirror_hit': {
      const split = moverSplit(0.85, { brightness: 0.1, saturation: 0.88 }, {
        modManualAnchors: {
          brightness: 'bottom',
          xAxis: 'center',
          yAxis: 'center',
        },
        capabilities: caps,
      })
      split.baseParams.moverMode = 2
      split.baseParams.moverMirrorX = 1
      split.baseParams.moverMirrorY = 0
      return finishShot(
        look,
        [
          mkLfo(LfoShape.Sin, 4, splitModsForCount(1, () => ({ xAxis: 0.5 })), {
            phaseShift: 0,
          }),
          mkLfo(LfoShape.Sin, 4, splitModsForCount(1, () => ({ yAxis: 0.35 })), {
            phaseShift: 0.3,
          }),
          beatSquare(splitModsForCount(1, () => ({ brightness: 0.6 })), 1, {
            squareDuty: 0.16,
          }),
        ],
        [split]
      )
    }
    default:
      return null
  }
}

/**
 * Build a bank of impact one-shots for the patched rig.
 * Skips looks the rig/prefs cannot support (no random substitutes that change the job).
 */
export function generateOneShotsForRig(
  rig: SceneGenerationRigInput,
  options: GenerateOneShotsOptions = {}
): OneShot_t[] {
  const rng = createSeededRng(options.seed ?? Date.now())
  const profile = analyzeRigProfile(rig)
  const lookPrefs: SceneGenerationLookPrefs = {
    ...DEFAULT_SCENE_GENERATION_LOOK,
    ...options.look,
    enhancements: {
      ...DEFAULT_SCENE_GENERATION_LOOK.enhancements,
      ...(options.look?.enhancements ?? {}),
    },
  }
  const caps = resolveSceneGenerationCapabilities(profile, lookPrefs)

  const shots: OneShot_t[] = []
  for (const look of IMPACT_ONE_SHOT_LOOKS) {
    const built = realizeImpactLook(look, rng, profile, caps)
    if (built) {
      applyHandBuiltShowRules(built, {
        hasMovers: profile.hasMovers,
        sparse: true,
      })
      shots.push(built)
    }
  }
  return shots
}
