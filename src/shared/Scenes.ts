import { Params, initBaseParams } from './params'
import {
  Modulator,
  initModulator,
  type ModManualAnchor,
  type SplitModShaping,
} from './modulation'
import { RandomizerOptions, initRandomizerOptions } from './randomizer'
import { ChaseOptions, initChaseOptions } from './chase'
import { ColorOrganOptions, initColorOrganOptions } from './colorOrgan'
import { nanoid } from 'nanoid'
import {
  LayerConfig,
  ProjectionMappingConfig,
  initLayerConfig,
  initProjectionMappingConfig,
} from '../visualizer/threejs/layers/LayerConfig'
import { createVjLookScenes } from './visualizerPresets'
import { ALL_GROUP_NAME } from './fixtureGroups'

export interface SceneBase {
  name: string
  epicness: number
  autoEnabled: boolean
}

export interface SplitScene_t {
  baseParams: Params
  /**
   * Per-parameter manual cursor anchor for combining modulation with the base
   * set-point (see `ModManualAnchor` in modulation.ts).
   */
  modManualAnchors?: Partial<Record<string, ModManualAnchor>>
  /**
   * Optional invert / phase offset / stair-step applied to LFO drivers on this split only.
   */
  splitModShaping?: SplitModShaping
  randomizer: RandomizerOptions
  /** Sequential fixture/pixel chase (same slot bank as randomizer). */
  chase: ChaseOptions
  /** Audio spectrum bands mapped to assigned colors, position, hue, and brightness. */
  colorOrgan: ColorOrganOptions
  // true = include group | false = include not group
  groups: { [key: string]: boolean | undefined }
}

export function initSplitScene(): SplitScene_t {
  return {
    baseParams: initBaseParams(),
    randomizer: initRandomizerOptions(),
    chase: initChaseOptions(),
    colorOrgan: initColorOrganOptions(),
    // First / new splits target every fixture via virtual All.
    groups: { [ALL_GROUP_NAME]: true },
  }
}

export interface LightScene_t extends SceneBase {
  modulators: Modulator[]
  splitScenes: SplitScene_t[]
  /**
   * Per-scene routing from performance bank control id → destination actions.
   * Each value is a list of MidiAction objects (see deviceState). Legacy saves
   * stored a single action object; `fixLightScenes` wraps that in a one-element array.
   * Only the active scene's list is applied when a performance value changes.
   */
  performanceRoutes?: { [controlId: string]: unknown }
}

export function initLightScene(): LightScene_t {
  return {
    name: 'Name',
    epicness: 0,
    autoEnabled: true,
    modulators: [initModulator(1)],
    splitScenes: [initSplitScene()],
    performanceRoutes: {},
  }
}

export interface VisualScene_t extends SceneBase {
  config: LayerConfig
  transition: VisualSceneTransitionConfig
}

export type VisualSceneTransitionType =
  | 'cut'
  | 'fade'
  | 'dissolve'
  | 'flash'

export interface VisualSceneTransitionConfig {
  type: VisualSceneTransitionType
  durationMs: number
}

export function initVisualSceneTransitionConfig(): VisualSceneTransitionConfig {
  return {
    type: 'fade',
    durationMs: 420,
  }
}

export function initVisualScene(): VisualScene_t {
  return {
    name: 'Name',
    epicness: 0,
    autoEnabled: true,
    config: initLayerConfig('builtin'),
    transition: initVisualSceneTransitionConfig(),
  }
}

/** Append any starter visualizer presets whose names are not already present. */
export function includeMissingVjLookScenes(visual: VisualScenes_t): void {
  const existing = new Set(
    visual.ids
      .map((id) => visual.byId[id]?.name)
      .filter((name): name is string => typeof name === 'string' && name.length > 0)
  )
  for (const scene of createVjLookScenes()) {
    if (existing.has(scene.name)) continue
    const id = nanoid()
    visual.ids.push(id)
    visual.byId[id] = scene
    existing.add(scene.name)
  }
  if (visual.ids.length > 0 && visual.byId[visual.active] === undefined) {
    visual.active = visual.ids[0]
  }
}

export function initVisualScenesState(): VisualScenes_t {
  const ids: string[] = []
  const byId: { [key: string]: VisualScene_t } = {}

  for (const scene of createVjLookScenes()) {
    const id = nanoid()
    ids.push(id)
    byId[id] = scene
  }

  return {
    ids,
    byId,
    active: ids[0],
    auto: {
      enabled: false,
      epicness: 0,
      period: 1,
      energyMatchEnabled: false,
      matchAudioEnergy: false,
    },
    projectionMapping: initProjectionMappingConfig(),
  }
}

export interface AutoScene_t {
  enabled: boolean
  /** Manual energy target when energy matching uses the slider (not live audio). */
  epicness: number
  period: number
  /** When true, auto picks by closest scene energy on each period instead of random. */
  energyMatchEnabled: boolean
  /** When energy matching is on and audio input is active: use live audio energy. */
  matchAudioEnergy: boolean
}

type SceneID = string

interface ScenesState<T> {
  ids: SceneID[]
  byId: { [key: SceneID]: T }
  active: SceneID
  auto: AutoScene_t
}

export type LightScenes_t = ScenesState<LightScene_t>
export type VisualScenes_t = ScenesState<VisualScene_t> & {
  /** Mapping shared by every visual scene in this project. */
  projectionMapping: ProjectionMappingConfig
}

export interface ScenesStateBundle {
  light: LightScenes_t
  visual: VisualScenes_t
}

export type SceneType = keyof ScenesStateBundle

export function initScenesState<T>(defaultScene: T): ScenesState<T> {
  const initID = nanoid()
  return {
    ids: [initID],
    byId: {
      [initID]: defaultScene,
    },
    active: initID,
    auto: {
      enabled: false,
      epicness: 0,
      period: 1,
      energyMatchEnabled: false,
      matchAudioEnergy: false,
    },
  }
}
