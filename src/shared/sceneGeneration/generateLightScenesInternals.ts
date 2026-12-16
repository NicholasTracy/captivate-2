import { LightScene_t } from '../Scenes'
import { LfoShape } from '../oscillator'
import { SeededRng } from './rng'
import {
  buildGroupZones,
  buildLeftRightZones,
  buildSpatialZonesFromRig,
  pickGroupFamily,
  resolveChaseGroupZones,
  RigProfile,
} from './rigProfile'
import type {
  ResolvedSceneGenerationPrefs,
  SceneGenerationCapabilities,
} from './sceneGenerationOptions'
import { capabilityActive } from './sceneGenerationOptions'
import {
  ALL_GROUPS,
  beatSquare,
  buildMoverBeatTiltSweepMods,
  buildMoverPanCascadeMods,
  buildMoverPatternMods,
  buildMoverRowColumnSplits,
  buildMoverWheelMods,
  defaultRandomizer,
  defaultRowColumnZones,
  directorLfo,
  pickLfoPeriod,
  mkAudioBand,
  mkEnergyLfo,
  mkLfo,
  mkSplit,
  moverChoreoSplit,
  moverSplit,
  parkedMoverSplit,
  resolveMoverColumnCount,
  RAND,
  splitModsForCount,
  wigWagFlashMod,
  withColorOrgan,
  withColorOrganOnSplits,
  withPeriodSpeedDirector,
  zoneSplit,
  buildChaseZones,
  withStaggeredPhase,
  withOpposingHalvesPhase,
  chaseZoneSplit,
  chaseBrightnessMod,
  chasePeriodBeats,
  type ChaseDirection,
  type MoverChoreoStyle,
} from './sceneBuilders'
import {
  colorOrganCraft,
  familyForLadderIndex,
  hueShift,
  paletteHue,
  parkPoseForSceneIndex,
  washParams,
  type ColorOrganCraftIntent,
  type LookFamily,
} from './lookCraft'
import {
  PROFESSIONAL_CORE_LOOKS,
  type ProfessionalLookDef,
  type ProfessionalLookId,
} from './professionalLookCatalog'

/** Short flavors only used when two recipes collide on the same title. */
const NAME_FLAVORS = [
  'Stage',
  'Room',
  'Floor',
  'Club',
  'Hall',
  'Live',
  'Main',
  'Peak',
  'Soft',
  'Wide',
] as const

/** @deprecated Prefer PROFESSIONAL_CORE_LOOKS[*].epicness — kept for mover index offsets. */
const EPICNESS_LADDER = PROFESSIONAL_CORE_LOOKS.map((look) => look.epicness)

type MoverShowcaseKind =
  | { kind: 'smooth'; mode: 'sweep' | 'tandem' | 'mirror' | 'peak' }
  | { kind: 'choreo'; style: MoverChoreoStyle }

const MOVER_SHOWCASES: Array<{ epicness: number } & MoverShowcaseKind> = [
  { epicness: 0.38, kind: 'smooth', mode: 'sweep' },
  { epicness: 0.58, kind: 'smooth', mode: 'tandem' },
  { epicness: 0.64, kind: 'choreo', style: 'tiltSweep' },
  { epicness: 0.71, kind: 'choreo', style: 'panCascade' },
  { epicness: 0.74, kind: 'smooth', mode: 'mirror' },
  { epicness: 0.9, kind: 'smooth', mode: 'peak' },
]

type ChaseShowcaseKind =
  | { kind: 'color'; axis: 'columns' | 'rows'; direction: ChaseDirection; label: string }
  | { kind: 'blanking'; axis: 'columns' | 'rows'; direction: ChaseDirection; label: string }
  | { kind: 'opposing'; label: string }

const CHASE_SHOWCASES: Array<{ epicness: number } & ChaseShowcaseKind> = [
  {
    epicness: 0.4,
    kind: 'color',
    axis: 'columns',
    direction: 'forward',
    label: 'Strip Chase L→R',
  },
  {
    epicness: 0.46,
    kind: 'blanking',
    axis: 'columns',
    direction: 'reverse',
    label: 'Pulse Chase R→L',
  },
  {
    epicness: 0.52,
    kind: 'color',
    axis: 'rows',
    direction: 'forward',
    label: 'Strip Cascade Top→Bottom',
  },
  {
    epicness: 0.58,
    kind: 'blanking',
    axis: 'rows',
    direction: 'reverse',
    label: 'Pulse Rise Bottom→Top',
  },
  {
    epicness: 0.64,
    kind: 'color',
    axis: 'columns',
    direction: 'mirrorOut',
    label: 'Mirror Chase Outward',
  },
  {
    epicness: 0.7,
    kind: 'opposing',
    label: 'Split Chase Opposing Halves',
  },
]

export const DEFAULT_SAVE_LIGHT_SEED = 'captivate-default-save-v1'

interface SceneBuildContext {
  rng: SeededRng
  profile: RigProfile
  epicness: number
  index: number
  capabilities: SceneGenerationCapabilities
}

type BuiltScene = Omit<LightScene_t, 'autoEnabled'> & { name: string }

/** Prefer descriptive recipe titles; add a short flavor only on collisions. */
function finalizeSceneName(
  used: Set<string>,
  rng: SeededRng,
  baseName: string
): string {
  const cleaned = baseName.trim() || 'Generated Scene'
  if (!used.has(cleaned)) {
    used.add(cleaned)
    return cleaned
  }
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const candidate = `${rng.pick(NAME_FLAVORS)} ${cleaned}`
    if (!used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
  }
  const fallback = `${cleaned} ${used.size + 1}`
  used.add(fallback)
  return fallback
}

function chaseStripCount(profile: RigProfile): number {
  if (profile.fixtureCount >= 10) return 5
  if (profile.fixtureCount >= 6) return 4
  return 3
}

function ctxFamily(ctx: SceneBuildContext): LookFamily {
  return familyForLadderIndex(ctx.index)
}

function ctxHue(ctx: SceneBuildContext, family?: LookFamily): number {
  return paletteHue(ctx.rng, family ?? ctxFamily(ctx))
}

function fullStageSplit(
  ctx: SceneBuildContext,
  hue: number,
  intent: 'dim' | 'wash' | 'groove' | 'accent' | 'peak' = 'wash',
  patch: Record<string, number | undefined> = {}
) {
  return mkSplit(
    washParams(hue, intent, ctx.epicness, patch),
    defaultRandomizer,
    ALL_GROUPS,
    {
      modManualAnchors: {
        brightness: 'bottom',
        width: 'bottom',
        z: 'center',
        depth: 'center',
      },
    }
  )
}

function sceneHasMoverSplit(scene: BuiltScene): boolean {
  return scene.splitScenes.some((split) => split.groups?.Movers === true)
}

/**
 * When movers exist but aren't the featured motion, park them in an intentional
 * pose (fan / floor / cross / side) instead of leaving heads idle or straight up.
 */
function appendParkedMover(scene: BuiltScene, ctx: SceneBuildContext): BuiltScene {
  if (!capabilityActive(ctx.capabilities, 'movers') || sceneHasMoverSplit(scene)) {
    return scene
  }
  const poseId = parkPoseForSceneIndex(ctx.index)
  const washHue =
    typeof scene.splitScenes[0]?.baseParams.hue === 'number'
      ? scene.splitScenes[0]!.baseParams.hue
      : 0.55
  const parked = parkedMoverSplit(ctx.epicness, poseId, {
    hue: washHue,
    capabilities: ctx.capabilities,
  })
  return {
    ...scene,
    modulators: scene.modulators.map((modulator) => ({
      ...modulator,
      splitModulations: [...modulator.splitModulations, {}],
    })),
    splitScenes: [...scene.splitScenes, parked],
  }
}

function organIntentForLook(id: ProfessionalLookId): ColorOrganCraftIntent | null {
  switch (id) {
    case 'cool_wash':
    case 'warm_wash':
    case 'soft_dim':
    case 'ballad_wash':
    case 'ambient_glow':
    case 'beat_pulse':
    case 'offbeat_pulse':
    case 'half_time':
      return 'wash'
    case 'color_drift':
    case 'position_drift':
    case 'travel_bar_x':
    case 'travel_bar_y':
    case 'pos_sweep':
    case 'expand_iris':
      return 'drift'
    case 'kick_accent':
    case 'snare_accent':
    case 'hat_shimmer':
    case 'vocal_wash':
    case 'bass_drop':
      return 'audio'
    case 'energy_swell':
    case 'build_ramp':
      return 'energy'
    case 'call_response':
    case 'wigwag':
    case 'zone_wash':
    case 'dual_pulse':
      return 'spatial'
    case 'peak_drive':
    case 'open_peak':
      return 'peak'
    case 'strobe_gate':
      return null
  }
}

function applyOrganToScene(
  scene: BuiltScene,
  family: LookFamily,
  intent: ColorOrganCraftIntent
): BuiltScene {
  const craft = colorOrganCraft(family, intent)
  return {
    ...scene,
    splitScenes: withColorOrganOnSplits(scene.splitScenes, craft),
  }
}

/** Soft beat swell — readable pulse without hard flash. */
function softBeatPulse(
  splitMods: Array<Record<string, number | undefined>>,
  period = 1,
  extra: { phaseShift?: number; sinePeakWidth?: number } = {}
) {
  return mkLfo(LfoShape.Sin, period, splitMods, {
    phaseShift: extra.phaseShift ?? 0,
    sinePeakWidth: extra.sinePeakWidth ?? 0.28,
  })
}

/** Two zones sharing one color family — partner hue is analogous, not random. */
function dualZoneSplits(ctx: SceneBuildContext, hue: number) {
  const partner = hueShift(hue, 0.1)
  const zones = buildGroupZones(ctx.profile, 2)
  if (zones.length >= 2 && zones.every((zone) => zone.groupName)) {
    return zones.slice(0, 2).map((zone, index) =>
      zoneSplit(
        zone,
        index === 0 ? hue : partner,
        {
          ...washParams(index === 0 ? hue : partner, 'groove', ctx.epicness, {
            width: 0.45,
            height: zone.height,
            x: zone.x,
            y: zone.y,
          }),
        },
        zone.groupName
      )
    )
  }
  const [left, right] = buildLeftRightZones(ctx.profile)
  return [
    zoneSplit(left, hue, {
      ...washParams(hue, 'groove', ctx.epicness, {
        width: left.width,
        height: left.height,
        x: left.x,
        y: left.y,
      }),
    }),
    zoneSplit(right, partner, {
      ...washParams(partner, 'groove', ctx.epicness, {
        width: right.width,
        height: right.height,
        x: right.x,
        y: right.y,
      }),
    }),
  ]
}

function buildWigWagScene(ctx: SceneBuildContext): BuiltScene {
  const pairFamily = pickGroupFamily(ctx.profile, {
    minGroups: 2,
    maxGroups: 4,
    preferredAxis: 'x',
  })
  const groupZones =
    pairFamily !== null
      ? buildGroupZones(ctx.profile, Math.min(4, pairFamily.groups.length))
      : null
  const useGroups =
    groupZones !== null &&
    groupZones.length >= 2 &&
    groupZones.every((zone) => zone.groupName)

  const cols = useGroups
    ? groupZones!.length
    : ctx.profile.fixtureCount >= 12
      ? 4
      : ctx.profile.fixtureCount >= 6
        ? 3
        : 2
  const rows = useGroups ? 1 : 2
  const zones = useGroups
    ? groupZones!
    : buildSpatialZonesFromRig(ctx.profile, cols, rows)
  const splitCount = zones.length
  const period = pickLfoPeriod(ctx.rng, 4)
  const peakWidth = 0.11
  const hue = ctxHue(ctx)

  return {
    name: useGroups
      ? pairFamily!.label === 'Stage groups'
        ? 'Wig-Wag Group Halves'
        : `Wig-Wag · ${pairFamily!.label}`
      : 'Wig-Wag Halves',
    epicness: ctx.epicness,
    modulators: [
      wigWagFlashMod(splitCount, 0.58, {
        period: Math.max(period, 4),
        parity: 0,
        sinePeakWidth: Math.max(peakWidth, 0.22),
      }),
      wigWagFlashMod(splitCount, 0.58, {
        period: Math.max(period, 4),
        parity: 1,
        phaseShift: 0.5,
        sinePeakWidth: Math.max(peakWidth, 0.22),
      }),
      mkLfo(
        LfoShape.Sin,
        pickLfoPeriod(ctx.rng, 16),
        splitModsForCount(splitCount, (index) =>
          index % 2 === 0 ? { hue: 0.06 } : { hue: 0.06 }
        ),
        { phaseShift: 0.15 }
      ),
    ],
    splitScenes: zones.map((zone, index) =>
      zoneSplit(
        zone,
        hueShift(hue, (index % 2) * 0.08),
        {
          brightness: 0.14,
          saturation: 0.72,
        },
        zone.groupName
      )
    ),
  }
}

type SceneRecipe = (ctx: SceneBuildContext) => BuiltScene

const AUDIO_BAND_NAMES: Record<
  'kick' | 'snare' | 'hat' | 'vocal' | 'mid' | 'bass',
  string
> = {
  kick: 'Kick Accent',
  snare: 'Snare Accent',
  hat: 'Hi-Hat Shimmer',
  vocal: 'Vocal Wash',
  mid: 'Mid Band Glow',
  bass: 'Bass Drop',
}

function recipeCoolWash(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'cool')
  return {
    name: 'Cool Stage Wash',
    epicness: ctx.epicness,
    modulators: [
      mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ brightness: 0.18 }]),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'wash')],
  }
}

function recipeWarmWash(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'warm')
  return {
    name: 'Warm Stage Wash',
    epicness: ctx.epicness,
    modulators: [
      mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ brightness: 0.16 }]),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'wash', { saturation: 0.52 })],
  }
}

function recipeDimWash(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'amber')
  return {
    name: 'Soft Dim Wash',
    epicness: ctx.epicness,
    modulators: [
      mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 32), [{ brightness: 0.12 }]),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'dim')],
  }
}

function recipeAmbientGlow(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'cyan')
  return {
    name: 'Ambient Glow',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ brightness: 0.28 }])],
      { targets: [0], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [fullStageSplit(ctx, hue, 'wash', { saturation: 0.48 })],
  }
}

function recipeSoftColorDrift(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx)
  return {
    name: 'Soft Color Drift',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ brightness: 0.16 }]),
        // Family-local hue travel; center anchor keeps wash readable.
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 32), [{ hue: 0.1 }], {
          phaseShift: 0.15,
        }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 32), [{ saturation: 0.14 }], {
          phaseShift: 0.35,
        }),
      ],
      { targets: [0, 1], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [
      mkSplit(
        washParams(hue, 'wash', ctx.epicness),
        defaultRandomizer,
        ALL_GROUPS,
        {
          modManualAnchors: {
            brightness: 'bottom',
            width: 'bottom',
            hue: 'center',
            saturation: 'center',
          },
        }
      ),
    ],
  }
}

/** Slow romantic wash — bri/sat swell, tiny hue, no flash. */
function recipeBalladWash(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'magenta')
  return {
    name: 'Ballad Wash',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 32), [
          { brightness: 0.28, saturation: 0.22 },
        ]),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 32), [{ hue: 0.06 }], {
          phaseShift: 0.2,
        }),
      ],
      { targets: [0, 1], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [
      mkSplit(
        washParams(hue, 'wash', ctx.epicness, {
          brightness: 0.22,
          saturation: 0.55,
          width: 0.95,
        }),
        defaultRandomizer,
        ALL_GROUPS,
        {
          modManualAnchors: {
            brightness: 'bottom',
            saturation: 'bottom',
            hue: 'center',
            width: 'bottom',
          },
        }
      ),
    ],
  }
}

function recipeSoftPositionDrift(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'violet')
  return {
    name: 'Soft Position Drift',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ x: 0.45 }], {
          phaseShift: 0,
        }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ y: 0.32 }], {
          phaseShift: 0.25,
        }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [
          { z: 0.28, depth: 0.22 },
        ], { phaseShift: 0.1 }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ brightness: 0.14 }]),
      ],
      { targets: [0, 1], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [
      mkSplit(
        washParams(hue, 'accent', ctx.epicness, {
          width: 0.5,
          height: 0.65,
          positionFeather: 0.08,
        }),
        RAND.soft,
        ALL_GROUPS,
        {
          modManualAnchors: {
            x: 'center',
            y: 'center',
            z: 'center',
            depth: 'center',
            brightness: 'bottom',
          },
        }
      ),
    ],
  }
}

function recipeBeatPulse(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'magenta')
  return {
    name: 'On-Beat Pulse',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse([{ brightness: 0.48, width: 0.22, saturation: 0.12 }], 1, {
        sinePeakWidth: 0.26,
      }),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'groove')],
  }
}

function recipeOffbeatPulse(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'lime')
  return {
    name: 'Offbeat Pulse',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse([{ brightness: 0.44, width: 0.2, saturation: 0.1 }], 1, {
        phaseShift: 0.5,
        sinePeakWidth: 0.28,
      }),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'groove')],
  }
}

function recipeHalfTimeGate(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'red')
  return {
    name: 'Half-Time Gate',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse([{ brightness: 0.55, width: 0.22, hue: 0.04 }], 2, {
        sinePeakWidth: 0.3,
      }),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'groove', { saturation: 0.8 })],
  }
}

function recipeAudioBand(
  ctx: SceneBuildContext,
  band: 'kick' | 'snare' | 'hat' | 'vocal' | 'mid' | 'bass'
): BuiltScene {
  const familyByBand: Record<typeof band, LookFamily> = {
    kick: 'red',
    snare: 'cyan',
    hat: 'cool',
    vocal: 'magenta',
    mid: 'lime',
    bass: 'violet',
  }
  const hue = paletteHue(ctx.rng, familyByBand[band])
  const amount =
    band === 'kick' || band === 'bass'
      ? 0.42 + ctx.epicness * 0.16
      : 0.32 + ctx.epicness * 0.12
  const colorCompanion =
    band === 'hat'
      ? { saturation: 0.22 }
      : band === 'vocal'
        ? { hue: 0.05, saturation: 0.18 }
        : { saturation: 0.14 }
  return {
    name: AUDIO_BAND_NAMES[band],
    epicness: ctx.epicness,
    modulators: [
      mkAudioBand([{ brightness: amount, ...colorCompanion }], band, {
        audioMax: 0.38 + ctx.epicness * 0.12,
        audioAttack: band === 'kick' || band === 'bass' ? 0.7 : 0.62,
        audioDecay: 0.42,
      }),
    ],
    splitScenes: [
      fullStageSplit(ctx, hue, band === 'hat' ? 'accent' : 'groove'),
    ],
  }
}

function recipeDualPulse(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx)
  const splits = dualZoneSplits(ctx, hue)
  return {
    name: 'Dual Side Pulse',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse(
        splits.map(() => ({ brightness: 0.5, saturation: 0.1 })),
        1,
        { sinePeakWidth: 0.3 }
      ),
      mkLfo(
        LfoShape.Sin,
        pickLfoPeriod(ctx.rng, 16),
        splits.map((_, index) => (index === 0 ? { hue: 0.06 } : { hue: 0.06 })),
        { phaseShift: 0.2 }
      ),
      directorLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [
        [0, 'phaseShift', 0.35],
      ]),
    ],
    splitScenes: splits.map((split, index) => ({
      ...split,
      splitModShaping:
        index === 1
          ? { phaseOffsetBeats: 0.5 }
          : split.splitModShaping,
    })),
  }
}

function recipeEnergySwell(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'warm')
  return {
    name: 'Energy Swell',
    epicness: ctx.epicness,
    modulators: [
      mkEnergyLfo(
        [{ brightness: 0.4 + ctx.epicness * 0.2, saturation: 0.3 }],
        ctx.epicness > 0.7 ? 'hot' : 'med'
      ),
    ],
    splitScenes: [fullStageSplit(ctx, hue, 'groove')],
  }
}

function recipeBuildRamp(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx, 'amber')
  return {
    name: 'Build Ramp',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(
          LfoShape.Ramp,
          pickLfoPeriod(ctx.rng, 16),
          [{ brightness: 0.65, saturation: 0.3 }],
          { rampCurve: 0.42 }
        ),
        mkAudioBand([{ brightness: 0.22 }], 'kick', { audioMax: 0.36 }),
      ],
      {
        targets: [0],
        bars: 16,
        depth: 'subtle',
        shape: LfoShape.Ramp,
        rng: ctx.rng,
      }
    ),
    splitScenes: [fullStageSplit(ctx, hue, 'groove')],
  }
}

function recipeSpectrumZones(ctx: SceneBuildContext): BuiltScene {
  const family = pickGroupFamily(ctx.profile, { minGroups: 2, maxGroups: 4 })
  const groupZones =
    family !== null
      ? buildGroupZones(ctx.profile, Math.min(4, family.groups.length))
      : null
  const useGroups =
    groupZones !== null &&
    groupZones.length >= 2 &&
    groupZones.every((zone) => zone.groupName)

  const zoneCount = useGroups
    ? groupZones!.length
    : Math.min(
        4,
        Math.max(
          2,
          ctx.profile.usableGroups.length ||
            (ctx.profile.fixtureCount >= 8 ? 4 : 2)
        )
      )
  const zones = useGroups
    ? groupZones!
    : buildSpatialZonesFromRig(ctx.profile, zoneCount, 1)
  const baseHue = ctxHue(ctx)

  return {
    name:
      useGroups && family !== null && family.label !== 'Stage groups'
        ? `Zone Wash · ${family.label}`
        : useGroups
          ? 'Group Zone Wash'
          : 'Zone Wash',
    epicness: ctx.epicness,
    modulators: [
      mkAudioBand(
        splitModsForCount(zoneCount, () => ({ brightness: 0.4 })),
        'mid',
        { audioMax: 0.4 }
      ),
    ],
    splitScenes: zones.map((zone, index) =>
      zoneSplit(
        zone,
        // Even spread across an analogous fan — readable as one look.
        hueShift(baseHue, (index / Math.max(1, zoneCount - 1)) * 0.14 - 0.07),
        { brightness: 0.3, saturation: 0.7 },
        zone.groupName
      )
    ),
  }
}

function recipePeakDrive(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'red')
  // Peak = controlled swell + kick — never randomize/spark soup, never accidental strobe.
  return {
    name: 'Peak Drive',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse([{ brightness: 0.62, width: 0.28, saturation: 0.18 }], 1, {
        sinePeakWidth: 0.24,
      }),
      mkAudioBand([{ brightness: 0.32, hue: 0.04 }], 'kick', {
        audioAttack: 0.78,
        audioDecay: 0.4,
      }),
    ],
    splitScenes: [
      mkSplit(
        washParams(hue, 'peak', ctx.epicness, {
          width: 0.58,
          brightness: 0.18,
        }),
        RAND.light,
        ALL_GROUPS,
        {
          modManualAnchors: {
            brightness: 'bottom',
            width: 'bottom',
            hue: 'center',
          },
        }
      ),
    ],
  }
}

function recipeOpenPeak(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'magenta')
  return {
    name: 'Open Peak',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse([{ brightness: 0.7, saturation: 0.22 }], 1, {
        sinePeakWidth: 0.32,
      }),
      mkEnergyLfo([{ brightness: 0.3, hue: 0.06 }], 'hot', { audioMax: 0.62 }),
      mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [{ depth: 0.35, z: 0.2 }]),
    ],
    splitScenes: [
      fullStageSplit(ctx, hue, 'peak', { width: 0.9, brightness: 0.26 }),
    ],
  }
}

function recipeMoverShowcase(
  ctx: SceneBuildContext,
  mode: 'sweep' | 'tandem' | 'mirror' | 'peak'
): BuiltScene {
  const pattern =
    mode === 'peak'
      ? 'crossScan'
      : mode === 'mirror'
        ? 'figureEight'
        : mode === 'tandem'
          ? 'horizontalArch'
          : 'slowDrift'
  const family: LookFamily = mode === 'peak' ? 'red' : 'cool'
  const hue = paletteHue(ctx.rng, family)
  const moverPatch =
    mode === 'tandem'
      ? { hue, moverMode: 1, moverSpread: 0.42, yAxis: 0.28 }
      : mode === 'mirror'
        ? {
            hue,
            moverMode: 2,
            moverMirrorX: 1,
            moverMirrorY: 0,
            yAxis: 0.34,
          }
        : mode === 'peak'
          ? {
              hue,
              moverMode: 1,
              moverSpread: 0.5,
              brightness: 0.28,
              saturation: 0.8,
              yAxis: 0.3,
            }
          : {
              // Floor sweep: park low toward dance floor, then sweep pan.
              hue,
              saturation: 0.55,
              yAxis: 0.16,
              z: 0.12,
              depth: 0.55,
            }

  const mods = [
    ...buildMoverPatternMods(
      pattern,
      ctx.epicness,
      2,
      ctx.rng.next(),
      ctx.capabilities
    ),
  ]
  if (mode === 'tandem') {
    mods.push(
      mkAudioBand([{ brightness: 0.14 }, { brightness: 0.18, saturation: 0.12 }], 'snare', {
        audioMax: 0.28,
      })
    )
  }
  if (mode === 'mirror') {
    mods.push(
      softBeatPulse([{ brightness: 0.16 }, { brightness: 0.2 }], 2, {
        sinePeakWidth: 0.3,
      })
    )
  }
  if (mode === 'peak') {
    mods.push(
      mkEnergyLfo([{ brightness: 0.2 }, { brightness: 0.24, hue: 0.05 }], 'hot')
    )
  }

  const moverNames = {
    sweep: 'Mover Floor Sweep',
    tandem: 'Mover Tandem Sweep',
    mirror: 'Mover Mirror Split',
    peak: 'Mover Peak Drive',
  } as const

  const wash = withColorOrgan(
    fullStageSplit(ctx, hue, 'wash', { brightness: 0.28, width: 0.8 }),
    colorOrganCraft(family, mode === 'peak' ? 'peak' : 'energy')
  )

  return {
    name: moverNames[mode],
    epicness: ctx.epicness,
    modulators: mods,
    splitScenes: [
      wash,
      moverSplit(ctx.epicness, moverPatch, {
        capabilities: ctx.capabilities,
      }),
    ],
  }
}

function recipeMoverChoreoShowcase(
  ctx: SceneBuildContext,
  style: MoverChoreoStyle
): BuiltScene {
  const hue = paletteHue(ctx.rng, 'cool')
  if (style === 'tiltSweep') {
    const phaseSeed = ctx.rng.next()
    return {
      name: 'Mover Beat Tilt Sweep',
      epicness: ctx.epicness,
      modulators: [
        ...buildMoverBeatTiltSweepMods(ctx.epicness, 2, phaseSeed),
        ...buildMoverWheelMods(2, ctx.epicness, ctx.capabilities, phaseSeed),
        mkAudioBand([{ brightness: 0.12 }, { brightness: 0.14 }], 'kick', {
          audioMax: 0.26,
        }),
      ],
      splitScenes: [
        withColorOrgan(
          fullStageSplit(ctx, hue, 'wash', { brightness: 0.26, width: 0.75 }),
          colorOrganCraft('cool', 'audio')
        ),
        moverChoreoSplit(
          ctx.epicness,
          { hue, yAxis: 0.28, z: 0.18, depth: 0.6 },
          { capabilities: ctx.capabilities }
        ),
      ],
    }
  }

  const columnCount = resolveMoverColumnCount(ctx.profile)
  const columns =
    ctx.profile.fixtureCount > 0
      ? buildSpatialZonesFromRig(ctx.profile, columnCount, 1).map((zone) => ({
          x: zone.x,
          y: zone.y,
          width: zone.width,
          height: 0.85,
        }))
      : defaultRowColumnZones(columnCount)
  const columnStartIndex = 1
  const totalSplits = 1 + columnCount
  const phaseSeed = ctx.rng.next()

  return {
    name: 'Mover Pan Cascade',
    epicness: ctx.epicness,
    modulators: [
      ...buildMoverPanCascadeMods(
        totalSplits,
        columnStartIndex,
        columnCount,
        phaseSeed
      ),
      ...buildMoverWheelMods(
        totalSplits,
        ctx.epicness,
        ctx.capabilities,
        phaseSeed
      ).map((mod) => ({
        ...mod,
        // Wheel mods from padSplitMods target last split only; expand empty pads.
        splitModulations: splitModsForCount(totalSplits, (index) =>
          index >= columnStartIndex
            ? mod.splitModulations[mod.splitModulations.length - 1] ?? {}
            : {}
        ),
      })),
    ],
    splitScenes: [
      withColorOrgan(
        fullStageSplit(ctx, hue, 'wash', {
          brightness: 0.3,
          saturation: 0.65,
          width: 0.72,
        }),
        colorOrganCraft('cool', 'energy')
      ),
      ...buildMoverRowColumnSplits(ctx.epicness, columns, {
        returnStaggerBeats: 16,
        capabilities: ctx.capabilities,
      }),
    ],
  }
}

function resolveRecipeChaseZones(
  ctx: SceneBuildContext,
  axis: 'columns' | 'rows',
  strips: number
) {
  const fromGroups = resolveChaseGroupZones(ctx.profile, axis, strips)
  if (fromGroups !== null) {
    return {
      zones: fromGroups.zones,
      familyLabel:
        fromGroups.family.label === 'Stage groups'
          ? null
          : fromGroups.family.label,
    }
  }
  return {
    zones: buildChaseZones(ctx.profile, axis, strips),
    familyLabel: null as string | null,
  }
}

function withFamilyLabel(base: string, familyLabel: string | null): string {
  if (familyLabel === null || familyLabel.length === 0) {
    return base
  }
  return `${base} · ${familyLabel}`
}

function recipeColorChase(
  ctx: SceneBuildContext,
  axis: 'columns' | 'rows',
  direction: ChaseDirection,
  label: string
): BuiltScene {
  const strips = chaseStripCount(ctx.profile)
  const { zones, familyLabel } = resolveRecipeChaseZones(ctx, axis, strips)
  const n = Math.max(2, zones.length)
  const beatsPerStep = 1
  const period = chasePeriodBeats(n, beatsPerStep)
  // One solid color for the chase — strips differ in time, not hue soup.
  const baseHue = ctxHue(ctx, axis === 'columns' ? 'cyan' : 'magenta')

  const family: LookFamily = axis === 'columns' ? 'cyan' : 'magenta'
  const organ = colorOrganCraft(family, 'spatial')
  return {
    name: withFamilyLabel(label, familyLabel),
    epicness: ctx.epicness,
    modulators: [
      chaseBrightnessMod(n, period, 0.72),
      mkLfo(
        LfoShape.Sin,
        pickLfoPeriod(ctx.rng, 16),
        splitModsForCount(n, () => ({ saturation: 0.12, hue: 0.04 })),
        { phaseShift: 0.2 }
      ),
    ],
    splitScenes: withStaggeredPhase(
      zones.map((zone) =>
        withColorOrgan(
          chaseZoneSplit(
            zone,
            baseHue,
            {
              saturation: 0.82,
              width: zone.width,
              height: zone.height,
            },
            zone.groupName
          ),
          organ
        )
      ),
      { beatsPerStep, direction }
    ),
  }
}

function recipeBlankingChase(
  ctx: SceneBuildContext,
  axis: 'columns' | 'rows',
  direction: ChaseDirection,
  label: string
): BuiltScene {
  const strips = chaseStripCount(ctx.profile)
  const { zones, familyLabel } = resolveRecipeChaseZones(ctx, axis, strips)
  const n = Math.max(2, zones.length)
  const beatsPerStep = 1
  const period = chasePeriodBeats(n, beatsPerStep)
  const baseHue = ctxHue(ctx, 'cool')
  const organ = colorOrganCraft('cool', 'spatial')

  return {
    name: withFamilyLabel(label, familyLabel),
    epicness: ctx.epicness,
    modulators: [
      chaseBrightnessMod(n, period, 0.78),
      mkLfo(
        LfoShape.Sin,
        pickLfoPeriod(ctx.rng, 16),
        splitModsForCount(n, () => ({ hue: 0.05 })),
        { phaseShift: 0.25 }
      ),
    ],
    splitScenes: withStaggeredPhase(
      zones.map((zone) =>
        withColorOrgan(
          chaseZoneSplit(
            zone,
            baseHue,
            {
              saturation: 0.65,
              brightness: 0,
              width: zone.width,
              height: zone.height,
            },
            zone.groupName
          ),
          organ
        )
      ),
      { beatsPerStep, direction }
    ),
  }
}

function recipeOpposingSplitChase(
  ctx: SceneBuildContext,
  label: string
): BuiltScene {
  const strips = Math.max(4, chaseStripCount(ctx.profile))
  const { zones, familyLabel } = resolveRecipeChaseZones(ctx, 'columns', strips)
  const n = Math.max(2, zones.length)
  const beatsPerStep = 1
  const period = chasePeriodBeats(Math.ceil(n / 2), beatsPerStep)
  const leftHue = paletteHue(ctx.rng, 'cool')
  const rightHue = hueShift(leftHue, 0.12)
  const organ = colorOrganCraft('cool', 'spatial')

  return {
    name: withFamilyLabel(label, familyLabel),
    epicness: ctx.epicness,
    modulators: [
      chaseBrightnessMod(n, period, 0.72),
      mkLfo(
        LfoShape.Sin,
        pickLfoPeriod(ctx.rng, 16),
        splitModsForCount(n, (index) =>
          index < n / 2 ? { hue: 0.04 } : { hue: 0.04 }
        ),
        { phaseShift: 0.2 }
      ),
    ],
    splitScenes: withOpposingHalvesPhase(
      zones.map((zone, index) =>
        withColorOrgan(
          chaseZoneSplit(
            zone,
            index < n / 2 ? leftHue : rightHue,
            {
              saturation: 0.8,
              width: zone.width,
              height: zone.height,
            },
            zone.groupName
          ),
          organ
        )
      ),
      beatsPerStep
    ),
  }
}

/** Single-split traveling bar — LFO drives the position pad across the stage. */
function recipeTravelingBar(
  ctx: SceneBuildContext,
  axis: 'x' | 'y',
  label: string
): BuiltScene {
  const period = pickLfoPeriod(ctx.rng, 16)
  const family: LookFamily = axis === 'x' ? 'cyan' : 'amber'
  const hue = paletteHue(ctx.rng, family)
  const barWidth = axis === 'x' ? 0.2 : 0.88
  const barHeight = axis === 'x' ? 0.92 : 0.2
  // Z tracks horizontal travel; depth tracks vertical — matches aerial feel.
  const primaryDepth =
    axis === 'x' ? ({ z: 0.42 } as const) : ({ depth: 0.45 } as const)
  const secondaryDepth =
    axis === 'x' ? ({ depth: 0.18 } as const) : ({ z: 0.16 } as const)

  return {
    name: label,
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Ramp, period, [{ [axis]: 0.98 }], { rampCurve: 0.4 }),
        mkLfo(LfoShape.Sin, period, [primaryDepth], { phaseShift: 0 }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [
          { brightness: 0.12, ...secondaryDepth },
        ]),
      ],
      {
        targets: [0],
        bars: 16,
        depth: 'subtle',
        shape: LfoShape.Sin,
        rng: ctx.rng,
      }
    ),
    splitScenes: [
      withColorOrgan(
        mkSplit(
          washParams(hue, 'accent', ctx.epicness, {
            x: 0.5,
            y: 0.5,
            width: barWidth,
            height: barHeight,
            brightness: 0.52 + ctx.epicness * 0.1,
            saturation: 0.9,
            positionFeather: 0.03,
          }),
          RAND.light,
          ALL_GROUPS,
          {
            modManualAnchors: {
              brightness: 'bottom',
              [axis]: 'center',
              z: 'center',
              depth: 'center',
            },
          }
        ),
        colorOrganCraft(family, 'drift')
      ),
    ],
  }
}

function recipePositionSweep(ctx: SceneBuildContext): BuiltScene {
  const period = pickLfoPeriod(ctx.rng, 16)
  const hue = paletteHue(ctx.rng, 'lime')
  return {
    name: 'Position Sweep L→R',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Sin, period, [{ x: 0.92 }], { phaseShift: 0 }),
        mkLfo(LfoShape.Sin, period, [{ width: 0.35, z: 0.38 }], {
          phaseShift: 0.25,
        }),
        mkLfo(LfoShape.Sin, period, [{ depth: 0.28, saturation: 0.12 }], {
          phaseShift: 0.5,
        }),
      ],
      { targets: [0, 1], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [
      withColorOrgan(
        mkSplit(
          washParams(hue, 'accent', ctx.epicness, {
            x: 0.5,
            y: 0.5,
            width: 0.32,
            height: 0.88,
            brightness: 0.48,
            positionFeather: 0.05,
          }),
          RAND.light,
          ALL_GROUPS,
          {
            modManualAnchors: {
              x: 'center',
              width: 'center',
              brightness: 'bottom',
              z: 'center',
              depth: 'center',
            },
          }
        ),
        colorOrganCraft('lime', 'drift')
      ),
    ],
  }
}

function recipeExpandingIris(ctx: SceneBuildContext): BuiltScene {
  const period = pickLfoPeriod(ctx.rng, 16)
  const hue = paletteHue(ctx.rng, 'warm')
  return {
    name: 'Expanding Iris',
    epicness: ctx.epicness,
    modulators: withPeriodSpeedDirector(
      [
        mkLfo(LfoShape.Sin, period, [{ width: 0.7, height: 0.7 }], {
          phaseShift: 0,
        }),
        mkLfo(LfoShape.Sin, period, [{ depth: 0.4, z: 0.15 }], {
          phaseShift: 0.15,
        }),
        mkLfo(LfoShape.Sin, pickLfoPeriod(ctx.rng, 16), [
          { brightness: 0.2, saturation: 0.12 },
        ]),
      ],
      { targets: [0], bars: 16, depth: 'subtle', rng: ctx.rng }
    ),
    splitScenes: [
      withColorOrgan(
        mkSplit(
          washParams(hue, 'accent', ctx.epicness, {
            x: 0.5,
            y: 0.5,
            width: 0.2,
            height: 0.2,
            brightness: 0.42,
            positionFeather: 0.07,
          }),
          RAND.light,
          ALL_GROUPS,
          {
            modManualAnchors: {
              width: 'bottom',
              height: 'bottom',
              brightness: 'bottom',
              depth: 'center',
              z: 'center',
            },
          }
        ),
        colorOrganCraft('warm', 'drift')
      ),
    ],
  }
}

function recipeCallResponse(ctx: SceneBuildContext): BuiltScene {
  const hue = ctxHue(ctx)
  const splits = dualZoneSplits(ctx, hue)
  const splitMods = splits.map((_, index) =>
    index === 0 ? { brightness: 0.55, saturation: 0.1 } : {}
  )
  const splitModsB = splits.map((_, index) =>
    index === 1 ? { brightness: 0.55, hue: 0.05 } : {}
  )
  return {
    name: 'Call & Response',
    epicness: ctx.epicness,
    modulators: [
      softBeatPulse(splitMods, 1, { sinePeakWidth: 0.3 }),
      softBeatPulse(splitModsB, 1, { phaseShift: 0.5, sinePeakWidth: 0.3 }),
    ],
    splitScenes: splits,
  }
}

function recipeStrobeColorGate(ctx: SceneBuildContext): BuiltScene {
  const hue = paletteHue(ctx.rng, 'red')
  const canStrobe = capabilityActive(ctx.capabilities, 'strobe')
  return {
    name: 'Strobe Gate',
    epicness: ctx.epicness,
    modulators: [
      // Intentional strobe look — keep a hard gate here only.
      beatSquare([{ brightness: 0.85 }], 1, { squareDuty: 0.12 }),
    ],
    splitScenes: [
      mkSplit(
        washParams(hue, 'peak', ctx.epicness, {
          width: 0.72,
          brightness: 0.12,
          ...(canStrobe ? { strobe: 0.55 } : {}),
        }),
        defaultRandomizer,
        ALL_GROUPS,
        { modManualAnchors: { brightness: 'bottom' } }
      ),
    ],
  }
}

/**
 * Map a professional look onto the best available recipe for this rig.
 * Missing beat/audio/spatial/strobe capabilities get intentional substitutes —
 * never random craft.
 */
function realizeProfessionalLook(
  look: ProfessionalLookDef,
  capabilities: SceneGenerationCapabilities
): SceneRecipe {
  const wantBeat = capabilityActive(capabilities, 'beat')
  const wantAudio = capabilityActive(capabilities, 'audio')
  const wantSpatial = capabilityActive(capabilities, 'spatial')
  const wantStrobe = capabilityActive(capabilities, 'strobe')

  const id: ProfessionalLookId = look.id
  switch (id) {
    case 'cool_wash':
      return recipeCoolWash
    case 'warm_wash':
      return recipeWarmWash
    case 'soft_dim':
      return recipeDimWash
    case 'ballad_wash':
      return recipeBalladWash
    case 'ambient_glow':
      return recipeAmbientGlow
    case 'color_drift':
      return recipeSoftColorDrift
    case 'position_drift':
      return wantSpatial ? recipeSoftPositionDrift : recipeSoftColorDrift
    case 'beat_pulse':
      return wantBeat ? recipeBeatPulse : recipeEnergySwell
    case 'offbeat_pulse':
      return wantBeat ? recipeOffbeatPulse : recipeAmbientGlow
    case 'half_time':
      return wantBeat ? recipeHalfTimeGate : recipeEnergySwell
    case 'kick_accent':
      return wantAudio
        ? (ctx) => recipeAudioBand(ctx, 'kick')
        : recipeEnergySwell
    case 'snare_accent':
      return wantAudio
        ? (ctx) => recipeAudioBand(ctx, 'snare')
        : recipeDualPulse
    case 'hat_shimmer':
      return wantAudio
        ? (ctx) => recipeAudioBand(ctx, 'hat')
        : recipeSoftColorDrift
    case 'vocal_wash':
      return wantAudio
        ? (ctx) => recipeAudioBand(ctx, 'vocal')
        : recipeAmbientGlow
    case 'energy_swell':
      return recipeEnergySwell
    case 'build_ramp':
      return recipeBuildRamp
    case 'travel_bar_x':
      return wantSpatial
        ? (ctx) => recipeTravelingBar(ctx, 'x', look.name)
        : recipeBuildRamp
    case 'pos_sweep':
      return wantSpatial ? recipePositionSweep : recipeBuildRamp
    case 'bass_drop':
      return wantAudio
        ? (ctx) => recipeAudioBand(ctx, 'bass')
        : recipePeakDrive
    case 'expand_iris':
      return wantSpatial ? recipeExpandingIris : recipeSoftPositionDrift
    case 'call_response':
      return wantSpatial || wantBeat ? recipeCallResponse : recipeDualPulse
    case 'wigwag':
      return wantSpatial ? buildWigWagScene : recipeCallResponse
    case 'zone_wash':
      return wantSpatial ? recipeSpectrumZones : recipeDualPulse
    case 'travel_bar_y':
      return wantSpatial
        ? (ctx) => recipeTravelingBar(ctx, 'y', look.name)
        : recipeSoftColorDrift
    case 'dual_pulse':
      return recipeDualPulse
    case 'strobe_gate':
      return wantStrobe ? recipeStrobeColorGate : recipePeakDrive
    case 'peak_drive':
      return recipePeakDrive
    case 'open_peak':
      return recipeOpenPeak
    default:
      return recipeCoolWash
  }
}

function buildChaseShowcase(
  ctx: SceneBuildContext,
  showcase: (typeof CHASE_SHOWCASES)[number]
): BuiltScene {
  if (showcase.kind === 'color') {
    return recipeColorChase(ctx, showcase.axis, showcase.direction, showcase.label)
  }
  if (showcase.kind === 'blanking') {
    return recipeBlankingChase(ctx, showcase.axis, showcase.direction, showcase.label)
  }
  return recipeOpposingSplitChase(ctx, showcase.label)
}

/**
 * Weighted sample of ladder indices without replacement.
 * bias 0 → prefer low epicness, 1 → prefer high.
 */
function sampleLadderIndices(
  ladderLength: number,
  count: number,
  bias: number,
  rng: SeededRng
): number[] {
  const target = Math.max(0, Math.min(ladderLength - 1, bias * (ladderLength - 1)))
  const remaining = Array.from({ length: ladderLength }, (_, i) => i)
  const picked: number[] = []

  while (picked.length < count && remaining.length > 0) {
    let weightSum = 0
    const weights = remaining.map((index) => {
      const distance = Math.abs(index - target)
      const weight = 1 / (1 + distance * distance * 0.35)
      weightSum += weight
      return weight
    })
    let roll = rng.float(0, weightSum)
    let chosenSlot = remaining.length - 1
    for (let i = 0; i < remaining.length; i++) {
      roll -= weights[i]!
      if (roll <= 0) {
        chosenSlot = i
        break
      }
    }
    picked.push(remaining[chosenSlot]!)
    remaining.splice(chosenSlot, 1)
  }

  return picked.sort((a, b) => a - b)
}

export function buildCoreScenes(
  rng: SeededRng,
  profile: RigProfile,
  prefs: ResolvedSceneGenerationPrefs,
  capabilities: SceneGenerationCapabilities
): LightScene_t[] {
  const usedNames = new Set<string>()
  const scenes: LightScene_t[] = []
  const catalog = PROFESSIONAL_CORE_LOOKS
  // Skip strobe look entirely when peak strobe / strobe fixtures are off.
  const eligible = catalog.filter((look) => {
    if (look.id === 'strobe_gate' && !capabilityActive(capabilities, 'strobe')) {
      return false
    }
    return true
  })
  const indices =
    prefs.sceneCount === null
      ? eligible.map((_, index) => index)
      : sampleLadderIndices(
          eligible.length,
          Math.min(eligible.length, prefs.sceneCount),
          prefs.epicnessBias,
          rng
        )

  indices.forEach((index, buildIndex) => {
    const look = eligible[index]!
    const ctx: SceneBuildContext = {
      rng,
      profile,
      epicness: look.epicness,
      index: buildIndex,
      capabilities,
    }
    const recipe = realizeProfessionalLook(look, capabilities)
    let built = recipe(ctx)
    // Park movers on wash/zone looks so heads aren't forgotten (or straight up).
    built = appendParkedMover(built, ctx)
    const family = familyForLadderIndex(index)
    const organIntent = organIntentForLook(look.id)
    if (organIntent !== null) {
      // Organ after park so parked mover washes share the family gradient.
      built = applyOrganToScene(built, family, organIntent)
    }
    // Catalog name is the cue title; recipe may refine spatial labels.
    const title =
      built.name.trim().length > 0 && built.name !== look.name
        ? built.name
        : look.name
    scenes.push({
      ...built,
      name: finalizeSceneName(usedNames, rng, title),
      epicness: look.epicness,
      autoEnabled: true,
    })
  })

  return scenes
}

export function buildMoverScenes(
  rng: SeededRng,
  profile: RigProfile,
  capabilities: SceneGenerationCapabilities,
  maxCount?: number
): LightScene_t[] {
  if (!capabilityActive(capabilities, 'movers')) {
    return []
  }
  const usedNames = new Set<string>()
  const showcases =
    maxCount === undefined
      ? MOVER_SHOWCASES
      : MOVER_SHOWCASES.slice(0, Math.max(0, maxCount))

  return showcases.map((showcase, index) => {
    const ctx: SceneBuildContext = {
      rng,
      profile,
      epicness: showcase.epicness,
      index: EPICNESS_LADDER.length + index,
      capabilities,
    }
    const built =
      showcase.kind === 'choreo'
        ? recipeMoverChoreoShowcase(ctx, showcase.style)
        : recipeMoverShowcase(ctx, showcase.mode)
    return {
      ...built,
      name: finalizeSceneName(usedNames, rng, built.name),
      autoEnabled: true,
    }
  })
}

export function buildChaseScenes(
  rng: SeededRng,
  profile: RigProfile,
  capabilities: SceneGenerationCapabilities,
  maxCount?: number
): LightScene_t[] {
  if (!capabilityActive(capabilities, 'spatial')) {
    return []
  }
  const usedNames = new Set<string>()
  const showcases =
    maxCount === undefined
      ? CHASE_SHOWCASES
      : CHASE_SHOWCASES.slice(0, Math.max(0, maxCount))

  return showcases.map((showcase, index) => {
    const ctx: SceneBuildContext = {
      rng,
      profile,
      epicness: showcase.epicness,
      index: EPICNESS_LADDER.length + MOVER_SHOWCASES.length + index,
      capabilities,
    }
    const built = appendParkedMover(buildChaseShowcase(ctx, showcase), ctx)
    return {
      ...built,
      name: finalizeSceneName(usedNames, rng, built.name),
      autoEnabled: true,
    }
  })
}

export function buildLightScenesList(
  rng: SeededRng,
  profile: RigProfile,
  prefs: ResolvedSceneGenerationPrefs,
  capabilities: SceneGenerationCapabilities
): LightScene_t[] {
  const wantMovers = capabilityActive(capabilities, 'movers')
  const wantSpatial = capabilityActive(capabilities, 'spatial')
  let coreBudget = prefs.sceneCount
  let moverBudget: number | undefined
  let chaseBudget: number | undefined

  if (coreBudget !== null) {
    let remaining = coreBudget
    if (wantMovers) {
      moverBudget = Math.min(
        MOVER_SHOWCASES.length,
        Math.max(1, Math.floor(remaining * 0.22))
      )
      remaining -= moverBudget
    } else {
      moverBudget = 0
    }
    if (wantSpatial) {
      chaseBudget = Math.min(
        CHASE_SHOWCASES.length,
        Math.max(1, Math.floor(remaining * 0.28))
      )
      remaining -= chaseBudget
    } else {
      chaseBudget = 0
    }
    coreBudget = Math.max(1, remaining)
  }

  const corePrefs: ResolvedSceneGenerationPrefs = {
    ...prefs,
    sceneCount: coreBudget,
  }

  return [
    ...buildCoreScenes(rng, profile, corePrefs, capabilities),
    ...buildChaseScenes(rng, profile, capabilities, chaseBudget),
    ...buildMoverScenes(rng, profile, capabilities, moverBudget),
  ].sort((a, b) => a.epicness - b.epicness)
}
