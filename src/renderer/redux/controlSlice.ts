import { createSlice, PayloadAction } from '@reduxjs/toolkit'
import { LfoShape, normalizeLfoShape } from '../../shared/oscillator'
import { DefaultParam, Params } from '../../shared/params'
import { ReorderParams } from '../../shared/util'
import { clampNormalized, clamp } from '../../math/util'
import {
  quantizeBeatEighth,
  quantizePhaseShiftToBeatEighth,
} from '../../shared/lfoPeriod'
import {
  initModulator,
  type ModManualAnchor,
  type SplitModShaping,
  normSplitShapingForStore,
} from '../../shared/modulation'
import { nanoid } from 'nanoid'
import { RandomizerOptions, normalizeRandomizerOptions } from '../../shared/randomizer'
import {
  ChaseOptions,
  normalizeChaseOptions,
} from '../../shared/chase'
import {
  ColorOrganOptions,
  normalizeColorOrganOptions,
} from '../../shared/colorOrgan'
import cloneDeep from 'lodash.clonedeep'
import {
  LayerConfig,
  liftVisualProjectionMapping,
  normProjMapCfg,
} from '../../visualizer/threejs/layers/LayerConfig'
import {
  DeviceState,
  getActionID,
  initDeviceState,
  midiActions,
} from './deviceState'
import {
  AtmosFxtrConfig,
  AtmosLevelChConfig,
  AtmosTrigChConfig,
} from '../../shared/atmospherics'
import {
  ScenesStateBundle,
  initScenesState,
  initLightScene,
  initVisualScene,
  initVisualScenesState,
  LightScene_t,
  LightScenes_t,
  SplitScene_t,
  VisualScene_t,
  VisualScenes_t,
  SceneType,
  initSplitScene,
  VisualSceneTransitionConfig,
} from '../../shared/Scenes'
import { createVjLookScenes } from '../../shared/visualizerPresets'
import { reorderArray } from '../../shared/util'
import { normalizeAudioBandConfig } from '../../shared/audioEngine'
import {
  normalizeGroupIntensityMap,
  type GroupIntensityMap,
} from '../../shared/groupIntensity'
import {
  LOTUS_LANTERN_GROUP_NAME,
  lotusLanternAutoSplitNeedsDedication,
} from '../../shared/lotusLantern/state'
import {
  cellsOverlap,
  clampGridToBank,
  createPerformanceControl,
  findFreeGridSlot,
  clampPerformanceCellPx,
  initPerformanceBank,
  normalizeGridCell,
  PERFORMANCE_GRID_MAX,
  normalizePerformanceColor,
  normalizePerformanceOscAddress,
  normalizePerformanceRouteList,
  PERFORMANCE_COLOR_PRESETS,
  type PerformanceBank,
  type PerformanceControlKind,
} from '../../shared/performance'
import {
  applyPerformanceRouteToControlState,
  autoLabelForRoute,
} from './performanceRouteApply'
import type { MidiAction } from './deviceState'
import { currentOneShotEditCapture } from './oneShotEdit'
import {
  clampOneShotBeats,
  initOneShot,
  initOneShotsState,
  newOneShotId,
  normalizeOneShots,
  type OneShot_t,
  type OneShotPlay,
  type OneShotsState,
} from '../../shared/oneShots'

export interface ControlState extends ScenesStateBundle {
  device: DeviceState
  master: number
  /**
   * Per named fixture-group max brightness (0–1). Missing = 1.
   * Multiplies under global master on DMX/LED output.
   */
  groupIntensity: GroupIntensityMap
  /** Snap-grid performance pads/sliders; per-scene routes live on light scenes. */
  performance: PerformanceBank
  /** One-shot triggers. They override the playing scene only on parameters they set. */
  oneShots: OneShotsState
}
export function initControlState(): ControlState {
  return {
    light: initScenesState(initLightScene()),
    visual: initVisualScenesState(),
    device: initDeviceState(),
    master: 1,
    groupIntensity: {},
    performance: initPerformanceBank(),
    oneShots: initOneShotsState(),
  }
}

interface IncrementModulatorPayload {
  index: number
  flip: number
  phaseShift: number
  skew: number
  symmetricSkew: number
}

interface SetModulationPayload {
  splitIndex: number
  modIndex: number
  param: DefaultParam | string
  value: number | undefined
}

interface SetModManualAnchorPayload {
  splitIndex: number
  param: DefaultParam | string
  /** Omit or `'center'` clears stored anchor (default center behavior). */
  anchor?: ModManualAnchor
}

interface SetSplitModShapingPayload {
  splitIndex: number
  /** Full replacement; normalized before store (empty → field removed). */
  shaping: SplitModShaping | undefined
}

interface SetModulatorAudioConfigPayload {
  index: number
  audioBandLowHz?: number
  audioBandHighHz?: number
  audioThreshold?: number
  audioMax?: number
  audioAttack?: number
  audioDecay?: number
  audioEnergySmoothing?: number
  audioBandSmoothing?: number
}

interface SetModulatorWaveConfigPayload {
  index: number
  skew?: number
  sinePeakWidth?: number
  rampCurve?: number
  squareDuty?: number
  sawFlatten?: number
  noiseSeed?: number
  noiseSmoothing?: number
}

function ensureGroupSplitOnScene(
  scene: LightScene_t,
  group: string,
  defaultParams?: Params,
  removeParams?: string[]
) {
  const trimmed = group.trim()
  if (trimmed.length <= 0) return

  let splitIndex = scene.splitScenes.findIndex(
    (split) => split.groups[trimmed] === true
  )
  if (splitIndex < 0) {
    scene.splitScenes.push(initSplitScene())
    scene.modulators.forEach((modulator) => {
      modulator.splitModulations.push({})
    })
    splitIndex = scene.splitScenes.length - 1
    if (trimmed.toLowerCase() === LOTUS_LANTERN_GROUP_NAME.toLowerCase()) {
      // New splits start as All. Toys stay off All, and this split must not
      // keep driving every DMX fixture.
      scene.splitScenes[splitIndex].groups = {
        [LOTUS_LANTERN_GROUP_NAME]: true,
      }
    } else {
      scene.splitScenes[splitIndex].groups[trimmed] = true
    }
  }

  const split = scene.splitScenes[splitIndex]
  split.groups[trimmed] = true
  if (
    trimmed.toLowerCase() === LOTUS_LANTERN_GROUP_NAME.toLowerCase() &&
    lotusLanternAutoSplitNeedsDedication(split.groups)
  ) {
    split.groups = { [LOTUS_LANTERN_GROUP_NAME]: true }
  }
  if (defaultParams !== undefined) {
    for (const [param, value] of Object.entries(defaultParams)) {
      if (split.baseParams[param] === undefined) {
        split.baseParams[param] = value
      }
    }
  }

  if (Array.isArray(removeParams)) {
    for (const param of removeParams) {
      if (typeof param !== 'string' || param.trim().length <= 0) continue
      delete split.baseParams[param]
      if (split.modManualAnchors) {
        delete split.modManualAnchors[param]
        if (Object.keys(split.modManualAnchors).length === 0) {
          delete split.modManualAnchors
        }
      }
      for (const modulator of scene.modulators) {
        const modulation = modulator.splitModulations[splitIndex]
        if (modulation !== undefined) {
          delete modulation[param]
        }
      }
    }
  }
}

function modifyActiveLightScene(
  state: ControlState,
  callback: (scene: LightScene_t) => void
) {
  const oneShotId = currentOneShotEditCapture()
  if (oneShotId) {
    const shot = state.oneShots?.byId[oneShotId]
    if (shot) {
      callback(shot)
      return
    }
  }
  const scene = state.light.byId[state.light.active]
  if (scene) {
    callback(scene)
  }
}

function getSplitSceneSafe(
  scene: LightScene_t,
  splitIndex: number
): LightScene_t['splitScenes'][number] | undefined {
  if (!Number.isInteger(splitIndex)) {
    return undefined
  }
  if (splitIndex < 0 || splitIndex >= scene.splitScenes.length) {
    return undefined
  }
  return scene.splitScenes[splitIndex]
}

function modifyActiveVisualScene(
  state: ControlState,
  callback: (scene: VisualScene_t) => void
) {
  const scene = state.visual.byId[state.visual.active]
  if (scene) {
    callback(scene)
  }
}

function cloneProjectionMappingConfig(
  mapping: LayerConfig['projectionMapping']
): LayerConfig['projectionMapping'] {
  return {
    enabled: mapping.enabled === true,
    showAlignmentGrid: mapping.showAlignmentGrid !== false,
    showKeystoneGrid: mapping.showKeystoneGrid !== false,
    showSelectedOutputGrid: mapping.showSelectedOutputGrid === true,
    activeOutputId: mapping.activeOutputId,
    outputs: mapping.outputs.map((output) => ({
      id: output.id,
      name: output.name,
      enabled: output.enabled !== false,
      sourceRect: { ...output.sourceRect },
      corners: [
        { ...output.corners[0] },
        { ...output.corners[1] },
        { ...output.corners[2] },
        { ...output.corners[3] },
      ],
    })),
  }
}

function modifyActiveScene(
  state: ControlState,
  sceneType: SceneType,
  callback: (scene: VisualScene_t | LightScene_t) => void
) {
  const scene = state[sceneType].byId[state[sceneType].active]
  if (scene) {
    callback(scene)
  }
}

type ScopedAction<T> = PayloadAction<{
  sceneType: SceneType
  val: T
}>

type ParamsAction = PayloadAction<{
  splitIndex: number
  params: Params
}>

const scenesSlice = createSlice({
  name: 'scenes',
  initialState: initControlState(),
  reducers: {
    setMaster: (state, { payload }: PayloadAction<number>) => {
      state.master = payload
    },
    setGroupIntensity: (
      state,
      {
        payload,
      }: PayloadAction<{ group: string; intensity: number }>
    ) => {
      const name = payload.group.trim()
      if (name.length === 0) return
      const next = clampNormalized(payload.intensity)
      if (next >= 0.999) {
        delete state.groupIntensity[name]
        // Also clear any case-variant keys
        for (const key of Object.keys(state.groupIntensity)) {
          if (key.toLowerCase() === name.toLowerCase()) {
            delete state.groupIntensity[key]
          }
        }
        return
      }
      for (const key of Object.keys(state.groupIntensity)) {
        if (key.toLowerCase() === name.toLowerCase() && key !== name) {
          delete state.groupIntensity[key]
        }
      }
      state.groupIntensity[name] = next
    },
    setGroupIntensityMap: (
      state,
      { payload }: PayloadAction<GroupIntensityMap>
    ) => {
      state.groupIntensity = normalizeGroupIntensityMap(payload)
    },
    resetGroupIntensities: (state) => {
      state.groupIntensity = {}
    },

    // =====================   PERFORMANCE BANK   ===========================
    setPerformanceEditUnlocked: (
      state,
      { payload }: PayloadAction<boolean>
    ) => {
      state.performance.editUnlocked = payload === true
    },
    setPerformanceCellSize: (state, { payload }: PayloadAction<number>) => {
      state.performance.cellPx = clampPerformanceCellPx(payload)
    },
    setPerformanceGridSize: (
      state,
      { payload }: PayloadAction<{ cols: number; rows: number }>
    ) => {
      const cols = Math.min(
        PERFORMANCE_GRID_MAX,
        Math.max(2, Math.round(payload.cols))
      )
      const rows = Math.min(
        PERFORMANCE_GRID_MAX,
        Math.max(2, Math.round(payload.rows))
      )
      state.performance.cols = cols
      state.performance.rows = rows
      for (const control of Object.values(state.performance.controls)) {
        if (!control) continue
        control.grid = clampGridToBank(
          normalizeGridCell(control.grid, control.kind),
          cols,
          rows
        )
      }
    },
    addPerformanceControl: (
      state,
      { payload }: PayloadAction<{ kind: PerformanceControlKind }>
    ) => {
      if (!state.performance.editUnlocked) return
      const kind = payload.kind === 'pad' ? 'pad' : 'slider'
      const slot = findFreeGridSlot(state.performance, kind)
      if (!slot) return
      const used = new Set(
        Object.values(state.performance.controls).map((c) =>
          c.color.toLowerCase()
        )
      )
      const nextColor =
        PERFORMANCE_COLOR_PRESETS.find(
          (c) => !used.has(c.toLowerCase())
        ) ?? PERFORMANCE_COLOR_PRESETS[state.performance.order.length % PERFORMANCE_COLOR_PRESETS.length]
      const control = createPerformanceControl(kind, slot, undefined, nextColor)
      state.performance.controls[control.id] = control
      state.performance.order.push(control.id)
    },
    removePerformanceControl: (state, { payload }: PayloadAction<string>) => {
      if (!state.performance.editUnlocked) return
      const id = payload
      if (!state.performance.controls[id]) return
      delete state.performance.controls[id]
      state.performance.order = state.performance.order.filter((x) => x !== id)
      // Drop routes for this control from all light scenes
      for (const sceneId of state.light.ids) {
        const scene = state.light.byId[sceneId]
        if (scene?.performanceRoutes && id in scene.performanceRoutes) {
          delete scene.performanceRoutes[id]
        }
      }
    },
    movePerformanceControl: (
      state,
      { payload }: PayloadAction<{ id: string; x: number; y: number }>
    ) => {
      if (!state.performance.editUnlocked) return
      const control = state.performance.controls[payload.id]
      if (!control) return
      const bank = state.performance
      const next = clampGridToBank(
        normalizeGridCell(
          { ...control.grid, x: payload.x, y: payload.y },
          control.kind
        ),
        bank.cols,
        bank.rows
      )
      const overlap = Object.values(bank.controls).some(
        (c) => c && c.id !== control.id && cellsOverlap(next, c.grid)
      )
      if (overlap) {
        // Try nearby free slot with same size
        const free = findFreeGridSlot(bank, control.kind, control.id)
        if (!free) return
        control.grid = free
        return
      }
      control.grid = next
    },
    renamePerformanceControl: (
      state,
      { payload }: PayloadAction<{ id: string; label: string }>
    ) => {
      const control = state.performance.controls[payload.id]
      if (!control) return
      const label = payload.label.trim()
      if (label.length === 0) return
      control.label = label
      control.manuallyRenamed = true
    },
    setPerformanceControlColor: (
      state,
      { payload }: PayloadAction<{ id: string; color: string }>
    ) => {
      const control = state.performance.controls[payload.id]
      if (!control) return
      control.color = normalizePerformanceColor(payload.color)
    },
    setPerformanceControlValue: (
      state,
      {
        payload,
      }: PayloadAction<{ id: string; value: number; applyRoutes?: boolean }>
    ) => {
      const control = state.performance.controls[payload.id]
      if (!control) return
      const value = clampNormalized(payload.value)
      control.value = value
      if (payload.applyRoutes === false) return
      applyPerformanceRouteToControlState(state, payload.id, value)
    },
    firePerformancePad: (state, { payload }: PayloadAction<string>) => {
      const control = state.performance.controls[payload]
      if (!control || control.kind !== 'pad') return
      control.value = 1
      applyPerformanceRouteToControlState(state, payload, 1)
    },
    setPerformanceOscOut: (
      state,
      {
        payload,
      }: PayloadAction<{
        id: string
        enabled?: boolean
        address?: string
      }>
    ) => {
      const control = state.performance.controls[payload.id]
      if (!control) return
      if (payload.enabled !== undefined) {
        control.oscSendEnabled = payload.enabled === true
      }
      if (payload.address !== undefined) {
        control.oscAddress = normalizePerformanceOscAddress(payload.address)
      }
    },
    addPerformanceRoute: (
      state,
      {
        payload,
      }: PayloadAction<{ controlId: string; action: MidiAction }>
    ) => {
      const scene = state.light.byId[state.light.active]
      if (!scene) return
      if (!scene.performanceRoutes) {
        scene.performanceRoutes = {}
      }
      const list = normalizePerformanceRouteList(
        scene.performanceRoutes[payload.controlId]
      ) as MidiAction[]
      const nextId = getActionID(payload.action)
      if (list.some((action) => getActionID(action) === nextId)) {
        return
      }
      list.push(payload.action)
      scene.performanceRoutes[payload.controlId] = list
      const control = state.performance.controls[payload.controlId]
      if (control && !control.manuallyRenamed && list.length === 1) {
        control.label = autoLabelForRoute(payload.action)
      }
    },
    removePerformanceRoute: (
      state,
      {
        payload,
      }: PayloadAction<{ controlId: string; index: number }>
    ) => {
      const scene = state.light.byId[state.light.active]
      if (!scene?.performanceRoutes) return
      const list = normalizePerformanceRouteList(
        scene.performanceRoutes[payload.controlId]
      ) as MidiAction[]
      if (payload.index < 0 || payload.index >= list.length) return
      list.splice(payload.index, 1)
      if (list.length === 0) {
        delete scene.performanceRoutes[payload.controlId]
      } else {
        scene.performanceRoutes[payload.controlId] = list
      }
    },
    clearPerformanceRoute: (state, { payload }: PayloadAction<string>) => {
      const scene = state.light.byId[state.light.active]
      if (!scene?.performanceRoutes) return
      delete scene.performanceRoutes[payload]
    },

    // =====================   LIGHT & VISUAL SCENES   ===========================
    setAutoSceneEnabled: (
      state,
      { payload: { sceneType, val } }: ScopedAction<boolean>
    ) => {
      state[sceneType].auto.enabled = val
    },
    setAutoSceneBombacity: (
      state,
      { payload: { sceneType, val } }: ScopedAction<number>
    ) => {
      state[sceneType].auto.epicness = val
    },
    setAutoScenePeriod: (
      state,
      { payload: { sceneType, val } }: ScopedAction<number>
    ) => {
      state[sceneType].auto.period = val
    },
    setAutoSceneMatchAudioEnergy: (
      state,
      { payload: { sceneType, val } }: ScopedAction<boolean>
    ) => {
      state[sceneType].auto.matchAudioEnergy = val
    },
    setAutoSceneEnergyMatchEnabled: (
      state,
      { payload: { sceneType, val } }: ScopedAction<boolean>
    ) => {
      state[sceneType].auto.energyMatchEnabled = val
    },
    newScene: (state, { payload }: PayloadAction<SceneType>) => {
      const scenes = state[payload]
      const id = nanoid()
      scenes.ids.push(id)
      scenes.byId[id] =
        payload === 'light' ? initLightScene() : initVisualScene()
      scenes.active = id
    },
    addVjLooks: (state) => {
      const scenes = state.visual
      const existing = new Set(
        scenes.ids
          .map((id) => scenes.byId[id]?.name)
          .filter((name): name is string => typeof name === 'string' && name.length > 0)
      )
      let firstAdded: string | null = null
      for (const scene of createVjLookScenes()) {
        if (existing.has(scene.name)) continue
        const id = nanoid()
        scenes.ids.push(id)
        scenes.byId[id] = scene
        existing.add(scene.name)
        if (firstAdded === null) firstAdded = id
      }
      if (firstAdded !== null) {
        scenes.active = firstAdded
      }
    },
    removeScene: (
      state,
      { payload: { sceneType, val } }: ScopedAction<{ index: number }>
    ) => {
      const scenes = state[sceneType]
      if (val.index < 0 || val.index >= scenes.ids.length) {
        return
      }
      // Keep at least one scene so active/UI/engine never orphan.
      if (scenes.ids.length <= 1) {
        return
      }
      const id = scenes.ids[val.index]
      const removingActive = scenes.active === id
      scenes.ids.splice(val.index, 1)
      delete scenes.byId[id]
      if (removingActive || scenes.byId[scenes.active] === undefined) {
        scenes.active = scenes.ids[Math.min(val.index, scenes.ids.length - 1)]
      }
    },
    setActiveScene: (
      state,
      { payload: { sceneType, val } }: ScopedAction<string>
    ) => {
      state[sceneType].active = val
    },
    setActiveSceneIndex: (
      state,
      { payload: { sceneType, val } }: ScopedAction<number>
    ) => {
      const scenes = state[sceneType]
      if (val > -1 && scenes.ids.length > val) {
        const nextSceneId = scenes.ids[val]
        scenes.active = nextSceneId
      } else {
        console.error('Tried to set the scene to an out-of-bounds index')
      }
    },
    setActiveSceneBombacity: (
      state,
      { payload: { sceneType, val } }: ScopedAction<number>
    ) => {
      modifyActiveScene(state, sceneType, (scene) => {
        scene.epicness = val
      })
    },
    setActiveSceneAutoEnabled: (
      state,
      { payload: { sceneType, val } }: ScopedAction<boolean>
    ) => {
      modifyActiveScene(state, sceneType, (scene) => {
        scene.autoEnabled = val
      })
    },
    setActiveSceneName: (
      state,
      { payload: { sceneType, val } }: ScopedAction<string>
    ) => {
      modifyActiveScene(state, sceneType, (scene) => {
        scene.name = val
      })
    },
    reorderScene: (
      state,
      { payload: { sceneType, val } }: ScopedAction<ReorderParams>
    ) => {
      reorderArray(state[sceneType].ids, val)
    },
    copyActiveScene: (state, { payload }: PayloadAction<SceneType>) => {
      const scenes = state[payload]
      const active = scenes.byId[scenes.active]
      if (active === undefined) {
        return
      }
      const id = nanoid()
      scenes.ids.push(id)
      scenes.byId[id] = cloneDeep(active)
    },
    sortScenesByBombacity: (state, { payload }: PayloadAction<SceneType>) => {
      const scenes = state[payload]
      scenes.ids.sort((idLeft, idRight) => {
        const leftScene = scenes.byId[idLeft]
        const rightScene = scenes.byId[idRight]
        if (leftScene && rightScene)
          return leftScene.epicness - rightScene.epicness
        return 0
      })
    },
    autoBombacity: (state, { payload }: PayloadAction<SceneType>) => {
      const scenes = state[payload]
      const count = scenes.ids.length
      if (count === 0) return
      if (count === 1) {
        const onlyScene = scenes.byId[scenes.ids[0]]
        if (onlyScene) onlyScene.epicness = 0
        return
      }
      scenes.ids.forEach((id, i) => {
        const scene = scenes.byId[id]
        if (scene) scene.epicness = i / (count - 1)
      })
    },

    // =====================   LIGHT SCENES ONLY   ===========================
    resetLightScenes: (state, { payload }: PayloadAction<LightScenes_t>) => {
      state.light = payload
    },
    setModulatorShape: (
      state,
      { payload }: PayloadAction<{ index: number; shape: LfoShape }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        const nextShape = normalizeLfoShape(payload.shape)
        modulator.lfo.shape = nextShape
        if (nextShape === LfoShape.AudioBand) {
          const lfo = modulator.lfo
          const cap = 0.65
          if (lfo.audioMax > cap) {
            lfo.audioMax = cap
          }
          if (lfo.audioMax <= lfo.audioThreshold) {
            lfo.audioMax = Math.min(cap, lfo.audioThreshold + 0.01)
          }
        }
      })
    },
    setModulatorAudioConfig: (
      state,
      { payload }: PayloadAction<SetModulatorAudioConfigPayload>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        if (
          payload.audioBandLowHz !== undefined ||
          payload.audioBandHighHz !== undefined
        ) {
          const band = normalizeAudioBandConfig({
            lowHz:
              payload.audioBandLowHz !== undefined
                ? payload.audioBandLowHz
                : modulator.lfo.audioBandLowHz,
            highHz:
              payload.audioBandHighHz !== undefined
                ? payload.audioBandHighHz
                : modulator.lfo.audioBandHighHz,
          })
          modulator.lfo.audioBandLowHz = band.lowHz
          modulator.lfo.audioBandHighHz = band.highHz
        }
        if (payload.audioAttack !== undefined) {
          modulator.lfo.audioAttack = clampNormalized(payload.audioAttack)
        }
        if (payload.audioDecay !== undefined) {
          modulator.lfo.audioDecay = clampNormalized(payload.audioDecay)
        }
        if (payload.audioThreshold !== undefined) {
          modulator.lfo.audioThreshold = Math.min(
            0.99,
            clampNormalized(payload.audioThreshold)
          )
        }
        if (payload.audioMax !== undefined) {
          modulator.lfo.audioMax = clampNormalized(payload.audioMax)
        }
        if (modulator.lfo.audioMax <= modulator.lfo.audioThreshold) {
          modulator.lfo.audioMax = Math.min(1, modulator.lfo.audioThreshold + 0.01)
        }
        if (payload.audioEnergySmoothing !== undefined) {
          modulator.lfo.audioEnergySmoothing = clampNormalized(
            payload.audioEnergySmoothing
          )
        }
        if (payload.audioBandSmoothing !== undefined) {
          modulator.lfo.audioBandSmoothing = clampNormalized(
            payload.audioBandSmoothing
          )
        }
      })
    },
    setModulatorWaveConfig: (
      state,
      { payload }: PayloadAction<SetModulatorWaveConfigPayload>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        if (payload.skew !== undefined) {
          modulator.lfo.skew = clampNormalized(payload.skew)
        }
        if (payload.sinePeakWidth !== undefined) {
          modulator.lfo.sinePeakWidth = clampNormalized(payload.sinePeakWidth)
        }
        if (payload.rampCurve !== undefined) {
          modulator.lfo.rampCurve = clampNormalized(payload.rampCurve)
        }
        if (payload.squareDuty !== undefined) {
          modulator.lfo.squareDuty = clampNormalized(payload.squareDuty)
        }
        if (payload.sawFlatten !== undefined) {
          modulator.lfo.sawFlatten = clampNormalized(payload.sawFlatten)
        }
        if (payload.noiseSeed !== undefined) {
          modulator.lfo.noiseSeed = clampNormalized(payload.noiseSeed)
        }
        if (payload.noiseSmoothing !== undefined) {
          modulator.lfo.noiseSmoothing = clampNormalized(payload.noiseSmoothing)
        }
      })
    },
    setPeriod: (
      state,
      { payload }: PayloadAction<{ index: number; newVal: number }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        modulator.lfo.period = clamp(
          quantizeBeatEighth(payload.newVal),
          0.25,
          32
        )
      })
    },
    incrementPeriod: (
      state,
      { payload }: PayloadAction<{ index: number; amount: number }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        modulator.lfo.period = clamp(
          quantizeBeatEighth(modulator.lfo.period + payload.amount),
          0.25,
          16
        )
      })
    },
    incrementModulator: (
      state,
      { payload }: PayloadAction<IncrementModulatorPayload>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[payload.index]
        if (modulator === undefined) return
        modulator.lfo.flip = clampNormalized(modulator.lfo.flip + payload.flip)
        modulator.lfo.phaseShift = quantizePhaseShiftToBeatEighth(
          modulator.lfo.phaseShift + payload.phaseShift,
          modulator.lfo.period
        )
        modulator.lfo.skew = clampNormalized(modulator.lfo.skew + payload.skew)
        modulator.lfo.symmetricSkew = clampNormalized(
          modulator.lfo.symmetricSkew + payload.symmetricSkew
        )
      })
    },
    addModulator: (state, _: PayloadAction<void>) => {
      modifyActiveLightScene(state, (scene) => {
        scene.modulators.push(initModulator(scene.splitScenes.length))
      })
    },
    removeModulator: (state, { payload }: PayloadAction<number>) => {
      modifyActiveLightScene(state, (scene) => {
        scene.modulators.splice(payload, 1)
        const prefix = 'intermod:lfo:'
        scene.modulators.forEach((modulator) => {
          modulator.splitModulations = modulator.splitModulations.map((splitMod) => {
            if (!splitMod) return {}
            const remapped: Record<string, number | undefined> = {}
            for (const [key, value] of Object.entries(splitMod)) {
              if (!key.startsWith(prefix)) {
                remapped[key] = value
                continue
              }
              const [targetRaw, prop] = key.slice(prefix.length).split(':')
              const targetIndex = Number(targetRaw)
              if (!Number.isInteger(targetIndex) || !prop) {
                remapped[key] = value
                continue
              }
              if (targetIndex === payload) {
                continue
              }
              if (targetIndex > payload) {
                remapped[`${prefix}${targetIndex - 1}:${prop}`] = value
              } else {
                remapped[key] = value
              }
            }
            return remapped
          })
          const im = modulator.lfoInterModulation
          if (im === undefined) return
          const nextIm: Record<string, number> = {}
          for (const [key, value] of Object.entries(im)) {
            if (typeof value !== 'number' || !Number.isFinite(value)) continue
            if (!key.startsWith(prefix)) continue
            const remainder = key.slice(prefix.length)
            const [targetRaw, prop] = remainder.split(':')
            const targetIndex = Number(targetRaw)
            if (!Number.isInteger(targetIndex) || !prop) continue
            if (targetIndex === payload) continue
            const newT = targetIndex > payload ? targetIndex - 1 : targetIndex
            nextIm[`${prefix}${newT}:${prop}`] = value
          }
          if (Object.keys(nextIm).length > 0) {
            modulator.lfoInterModulation = nextIm
          } else {
            delete modulator.lfoInterModulation
          }
        })
      })
    },
    resetModulator: (state, { payload }: PayloadAction<number>) => {
      modifyActiveLightScene(state, (scene) => {
        if (scene.modulators[payload] === undefined) return
        scene.modulators[payload] = initModulator(scene.splitScenes.length)
      })
    },
    setModManualAnchor: (
      state,
      { payload }: PayloadAction<SetModManualAnchorPayload>
    ) => {
      const { splitIndex, param, anchor } = payload
      modifyActiveLightScene(state, (scene) => {
        const splitScene = getSplitSceneSafe(scene, splitIndex)
        if (splitScene === undefined) {
          return
        }
        if (anchor === undefined || anchor === 'center') {
          if (splitScene.modManualAnchors) {
            delete splitScene.modManualAnchors[param]
            if (Object.keys(splitScene.modManualAnchors).length === 0) {
              delete splitScene.modManualAnchors
            }
          }
          return
        }
        if (!splitScene.modManualAnchors) {
          splitScene.modManualAnchors = {}
        }
        splitScene.modManualAnchors[param] = anchor
      })
    },
    setSplitModShaping: (
      state,
      { payload }: PayloadAction<SetSplitModShapingPayload>
    ) => {
      const { splitIndex, shaping } = payload
      modifyActiveLightScene(state, (scene) => {
        const splitScene = getSplitSceneSafe(scene, splitIndex)
        if (splitScene === undefined) {
          return
        }
        const stored = normSplitShapingForStore(shaping)
        if (stored === undefined) {
          delete splitScene.splitModShaping
        } else {
          splitScene.splitModShaping = stored
        }
      })
    },
    setModulation: (
      state,
      { payload }: PayloadAction<SetModulationPayload>
    ) => {
      const { splitIndex, modIndex, param, value } = payload
      modifyActiveLightScene(state, (scene) => {
        const modulator = scene.modulators[modIndex]
        if (modulator === undefined) return

        if (typeof param === 'string' && param.startsWith('intermod:lfo:')) {
          if (modulator.lfoInterModulation === undefined) {
            modulator.lfoInterModulation = {}
          }
          const im = modulator.lfoInterModulation
          if (value === undefined) {
            delete im[param]
          } else {
            im[param] = value
          }
          if (Object.keys(im).length === 0) {
            delete modulator.lfoInterModulation
          }
          return
        }

        while (modulator.splitModulations.length <= splitIndex) {
          modulator.splitModulations.push({})
        }

        const splitModulation =
          modulator.splitModulations[splitIndex] ??
          (modulator.splitModulations[splitIndex] = {})

        if (value === undefined) {
          delete splitModulation[param]
        } else {
          splitModulation[param] = value
        }
      })
    },
    setBaseParams: (
      state,
      { payload: { params, splitIndex } }: ParamsAction
    ) => {
      for (let [key, value] of Object.entries(params)) {
        modifyActiveLightScene(state, (scene) => {
          const splitScene = getSplitSceneSafe(scene, splitIndex)
          if (splitScene === undefined) {
            return
          }
          const baseParams = splitScene.baseParams
          baseParams[key] = value
        })
      }
    },
    deleteBaseParams: (
      state,
      {
        payload: { params, splitIndex },
      }: PayloadAction<{
        splitIndex: number
        params: readonly (DefaultParam | string)[]
      }>
    ) => {
      for (const param of params) {
        modifyActiveLightScene(state, (scene) => {
          const splitScene = getSplitSceneSafe(scene, splitIndex)
          if (splitScene === undefined) {
            return
          }
          const baseParams = splitScene.baseParams
          delete baseParams[param]
          if (splitScene.modManualAnchors) {
            delete splitScene.modManualAnchors[param]
            if (Object.keys(splitScene.modManualAnchors).length === 0) {
              delete splitScene.modManualAnchors
            }
          }

          // Now remove the params from any modulators
          scene.modulators.forEach((modulator) => {
            const modulation = modulator.splitModulations[splitIndex]
            if (modulation !== undefined) {
              delete modulation[param]
            }
            const im = modulator.lfoInterModulation
            if (im !== undefined && param in im) {
              delete im[param]
              if (Object.keys(im).length === 0) {
                delete modulator.lfoInterModulation
              }
            }
          })
        })
      }
    },
    incrementBaseParams: (
      state,
      { payload: { params, splitIndex } }: ParamsAction
    ) => {
      for (let [key, amount] of Object.entries(params)) {
        modifyActiveLightScene(state, (scene) => {
          if (amount !== undefined) {
            const splitScene = getSplitSceneSafe(scene, splitIndex)
            if (splitScene === undefined) {
              return
            }
            const baseParams = splitScene.baseParams
            const currentVal = baseParams[key as DefaultParam]
            if (currentVal !== undefined) {
              baseParams[key as DefaultParam] = clampNormalized(
                currentVal + amount
              )
            }
          }
        })
      }
    },
    setRandomizer: (
      state,
      {
        payload: { key, value, splitIndex },
      }: PayloadAction<{
        key: keyof RandomizerOptions
        value: number
        splitIndex: number
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const splitScene = getSplitSceneSafe(scene, splitIndex)
        if (splitScene === undefined) {
          return
        }
        const next = normalizeRandomizerOptions({
          ...splitScene.randomizer,
          [key]: value,
        })
        splitScene.randomizer[key] = next[key]
      })
    },
    setChase: (
      state,
      {
        payload: { key, value, splitIndex },
      }: PayloadAction<{
        key: keyof ChaseOptions
        value: ChaseOptions[keyof ChaseOptions]
        splitIndex: number
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const splitScene = getSplitSceneSafe(scene, splitIndex)
        if (splitScene === undefined) {
          return
        }
        if (splitScene.chase === undefined) {
          splitScene.chase = normalizeChaseOptions({})
        }
        const next = normalizeChaseOptions({
          ...splitScene.chase,
          [key]: value,
        })
        if (key === 'direction') {
          splitScene.chase.direction = next.direction
        } else if (key === 'slotAxis') {
          splitScene.chase.slotAxis = next.slotAxis
        } else {
          splitScene.chase[key] = next[key] as number
        }
      })
    },
    setColorOrgan: (
      state,
      {
        payload: { splitIndex, patch },
      }: PayloadAction<{
        splitIndex: number
        patch: Partial<ColorOrganOptions>
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const splitScene = getSplitSceneSafe(scene, splitIndex)
        if (splitScene === undefined) {
          return
        }
        splitScene.colorOrgan = normalizeColorOrganOptions({
          ...normalizeColorOrganOptions(splitScene.colorOrgan),
          ...patch,
        })
      })
    },
    addSplitScene: (state, {}: PayloadAction<undefined>) => {
      modifyActiveLightScene(state, (scene) => {
        const split = initSplitScene()
        if (currentOneShotEditCapture()) {
          split.baseParams = {}
        }
        scene.splitScenes.push(split)
        scene.modulators.forEach((modulator) => {
          modulator.splitModulations.push({})
        })
      })
    },
    ensureSplitSceneForGroup: (
      state,
      {
        payload,
      }: PayloadAction<{
        group: string
        defaultParams?: Params
        removeParams?: string[]
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        ensureGroupSplitOnScene(
          scene,
          payload.group,
          payload.defaultParams,
          payload.removeParams
        )
      })
    },
    ensureSplitScenesForGroups: (
      state,
      {
        payload,
      }: PayloadAction<{
        groups: string[]
        target: 'active' | 'all'
      }>
    ) => {
      const groups = payload.groups
        .map((group) => group.trim())
        .filter((group) => group.length > 0)
      if (groups.length === 0) {
        return
      }

      const applyToScene = (scene: LightScene_t | undefined) => {
        if (scene === undefined) {
          return
        }
        for (const group of groups) {
          ensureGroupSplitOnScene(scene, group)
        }
      }

      if (payload.target === 'active') {
        applyToScene(state.light.byId[state.light.active])
        return
      }

      for (const sceneId of state.light.ids) {
        applyToScene(state.light.byId[sceneId])
      }
    },
    removeSplitSceneByIndex: (state, { payload }: PayloadAction<number>) => {
      modifyActiveLightScene(state, (scene) => {
        scene.splitScenes.splice(payload, 1)
        scene.modulators.forEach((modulator) => {
          modulator.splitModulations.splice(payload, 1)
        })
      })
    },
    removeDedicatedSplitSceneForGroup: (
      state,
      { payload }: PayloadAction<{ group: string }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const group = payload.group.trim()
        if (group.length <= 0) return

        const splitIndex = scene.splitScenes.findIndex((split) => {
          const entries = Object.entries(split.groups).filter(
            ([, included]) => included !== undefined
          )
          return (
            entries.length === 1 &&
            entries[0]![0] === group &&
            entries[0]![1] === true
          )
        })
        if (splitIndex < 0) return

        scene.splitScenes.splice(splitIndex, 1)
        scene.modulators.forEach((modulator) => {
          modulator.splitModulations.splice(splitIndex, 1)
        })
      })
    },
    restoreSplitSceneForGroup: (
      state,
      {
        payload,
      }: PayloadAction<{
        group: string
        splitScene: SplitScene_t
        splitModulations: Array<{ [key: string]: number | undefined }>
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        const group = payload.group.trim()
        if (group.length <= 0) return

        const restoredSplit: SplitScene_t = {
          baseParams: { ...payload.splitScene.baseParams },
          randomizer: { ...payload.splitScene.randomizer },
          chase: {
            ...(payload.splitScene.chase ?? normalizeChaseOptions({})),
          },
          colorOrgan: normalizeColorOrganOptions(payload.splitScene.colorOrgan),
          groups: { ...payload.splitScene.groups, [group]: true },
          ...(payload.splitScene.modManualAnchors
            ? { modManualAnchors: { ...payload.splitScene.modManualAnchors } }
            : {}),
        }

        let splitIndex = scene.splitScenes.findIndex(
          (split) => split.groups[group] === true
        )
        if (splitIndex < 0) {
          scene.splitScenes.push(restoredSplit)
          splitIndex = scene.splitScenes.length - 1
          scene.modulators.forEach((modulator, modIndex) => {
            const nextModulation = payload.splitModulations[modIndex]
            modulator.splitModulations.push(
              nextModulation ? { ...nextModulation } : {}
            )
          })
          return
        }

        scene.splitScenes[splitIndex] = restoredSplit
        scene.modulators.forEach((modulator, modIndex) => {
          while (modulator.splitModulations.length <= splitIndex) {
            modulator.splitModulations.push({})
          }
          const nextModulation = payload.splitModulations[modIndex]
          modulator.splitModulations[splitIndex] = nextModulation
            ? { ...nextModulation }
            : {}
        })
      })
    },
    setSceneGroup: (
      state,
      {
        payload: { index, group, val },
      }: PayloadAction<{
        index: number
        group: string
        val: boolean | undefined
      }>
    ) => {
      modifyActiveLightScene(state, (scene) => {
        if (val === undefined) {
          delete scene.splitScenes[index].groups[group]
        } else {
          scene.splitScenes[index].groups[group] = val
        }
      })
    },
    /** Drop Visualizer include/exclude from every split (e.g. visualizer window closed). */
    clearVisualizerGroupFiltersFromSplits: (state) => {
      modifyActiveLightScene(state, (scene) => {
        for (const split of scene.splitScenes) {
          if (split.groups.Visualizer !== undefined) {
            delete split.groups.Visualizer
          }
        }
      })
    },
    addOneShot: (state) => {
      const id = newOneShotId()
      state.oneShots.byId[id] = initOneShot()
      state.oneShots.ids.push(id)
      state.oneShots.editingId = id
    },
    removeOneShot: (state, { payload }: PayloadAction<string>) => {
      delete state.oneShots.byId[payload]
      state.oneShots.ids = state.oneShots.ids.filter((id) => id !== payload)
      state.oneShots.playing = state.oneShots.playing.filter(
        (play) => play.id !== payload
      )
      if (state.oneShots.editingId === payload) {
        state.oneShots.editingId = state.oneShots.ids[0] ?? null
      }
    },
    setOneShotEditing: (state, { payload }: PayloadAction<string | null>) => {
      if (payload !== null && !state.oneShots.byId[payload]) return
      state.oneShots.editingId = payload
    },
    setOneShotName: (
      state,
      { payload }: PayloadAction<{ id: string; name: string }>
    ) => {
      const shot = state.oneShots.byId[payload.id]
      if (shot) shot.name = payload.name
    },
    setOneShotBeats: (
      state,
      { payload }: PayloadAction<{ id: string; beats: number }>
    ) => {
      const shot = state.oneShots.byId[payload.id]
      if (!shot) return
      shot.beats = clampOneShotBeats(payload.beats)
    },
    triggerOneShot: (
      state,
      { payload }: PayloadAction<{ id: string; startBeat: number }>
    ) => {
      const shot = state.oneShots.byId[payload.id]
      if (!shot || !Number.isFinite(payload.startBeat)) return
      const now = payload.startBeat
      const stillPlaying: OneShotPlay[] = []
      for (const play of state.oneShots.playing) {
        if (play.id === payload.id) continue
        const other = state.oneShots.byId[play.id]
        if (!other || !Number.isFinite(play.startBeat)) continue
        if (now < play.startBeat + other.beats) stillPlaying.push(play)
      }
      stillPlaying.push({ id: payload.id, startBeat: now })
      state.oneShots.playing = stillPlaying
    },
    /**
     * Commit a generated impact one-shot bank.
     * `append` keeps existing shots; `replace` clears the bank first.
     */
    commitGeneratedOneShots: (
      state,
      {
        payload,
      }: PayloadAction<{
        mode: 'append' | 'replace'
        shots: OneShot_t[]
      }>
    ) => {
      const shots = Array.isArray(payload.shots) ? payload.shots : []
      if (payload.mode === 'replace') {
        state.oneShots = initOneShotsState()
      }
      for (const shot of shots) {
        const id = newOneShotId()
        state.oneShots.byId[id] = shot
        state.oneShots.ids.push(id)
      }
      state.oneShots = normalizeOneShots(state.oneShots)
      if (state.oneShots.ids.length > 0) {
        state.oneShots.editingId =
          state.oneShots.ids[state.oneShots.ids.length - 1] ?? null
      }
    },
    // =====================   VISUAL SCENES ONLY   ===========================
    resetVisualScenes: (state, { payload }: PayloadAction<VisualScenes_t>) => {
      state.visual = payload
      state.visual.projectionMapping = cloneProjectionMappingConfig(
        liftVisualProjectionMapping(state.visual)
      )
    },
    setVisualSceneConfig: (state, { payload }: PayloadAction<LayerConfig>) => {
      modifyActiveVisualScene(state, (scene) => (scene.config = payload))
    },
    setVisualProjectionMapping: (
      state,
      { payload }: PayloadAction<LayerConfig['projectionMapping']>
    ) => {
      state.visual.projectionMapping = cloneProjectionMappingConfig(
        normProjMapCfg(payload)
      )
    },
    setAllVisualScenesProjectionMapping: (
      state,
      { payload }: PayloadAction<LayerConfig['projectionMapping']>
    ) => {
      state.visual.projectionMapping = cloneProjectionMappingConfig(
        normProjMapCfg(payload)
      )
    },
    setActiveVisualSceneTransition: (
      state,
      { payload }: PayloadAction<Partial<VisualSceneTransitionConfig>>
    ) => {
      modifyActiveVisualScene(state, (scene) => {
        scene.transition = {
          ...scene.transition,
          ...payload,
        }
      })
    },

    // =====================   MIDI   ===========================================
    midiListen: (state, action) => midiActions.listen(state.device, action),
    keyboardListen: (state, action) =>
      midiActions.keyboardListen(state.device, action),
    clearKeyboardListening: (state) =>
      midiActions.clearKeyboardListening(state.device),
    midiSetKeyboardLearnMode: (state, action) =>
      midiActions.setKeyboardLearnMode(state.device, action),
    midiSetMidiOutLearnMode: (state, action) =>
      midiActions.setMidiOutLearnMode(state.device, action),
    setMidiOutAction: (state, action) =>
      midiActions.setMidiOutAction(state.device, action),
    removeMidiOutAction: (state, action) =>
      midiActions.removeMidiOutAction(state.device, action),
    setKeyboardShortcut: (state, action) =>
      midiActions.setKeyboardShortcut(state.device, action),
    removeKeyboardChord: (state, action) =>
      midiActions.removeKeyboardChord(state.device, action),
    clearButtonMapping: (state, action) =>
      midiActions.clearButtonMapping(state.device, action),
    midiSetButtonAction: (state, action) =>
      midiActions.setButtonAction(state.device, action),
    midiSetIsEditing: (state, action) =>
      midiActions.setIsEditing(state.device, action),
    midiSetSliderAction: (state, action) =>
      midiActions.setSliderAction(state.device, action),
    setDmxConnectable: (state, action) =>
      midiActions.setDmxConnectable(state.device, action),
    setMidiConnectable: (state, action) =>
      midiActions.setMidiConnectable(state.device, action),
    setMidiOutConnectable: (state, action) =>
      midiActions.setMidiOutConnectable(state.device, action),
    removeMidiAction: (state, action) =>
      midiActions.removeMidiAction(state.device, action),
    setArtNetConnectable: (state, action) =>
      midiActions.setArtNetConnectable(state.device, action),
    setOpenDmxRefreshRateHz: (state, action) =>
      midiActions.setOpenDmxRefreshRateHz(state.device, action),
    setUniverseCount: (state, action) =>
      midiActions.setUniverseCount(state.device, action),
    setDmxDeviceUniverse: (state, action) =>
      midiActions.setDmxDeviceUniverse(state.device, action),
    clearDmxDeviceUniverse: (state, action) =>
      midiActions.clearDmxDeviceUniverse(state.device, action),
    setDmxUsbWidgetProtocol: (state, action) =>
      midiActions.setDmxUsbWidgetProtocol(state.device, action),
    setArtNetUniverseRoute: (state, action) =>
      midiActions.setArtNetUniverseRoute(state.device, action),
    setSacnEnabled: (state, action) =>
      midiActions.setSacnEnabled(state.device, action),
    setSacnPriority: (state, action) =>
      midiActions.setSacnPriority(state.device, action),
    setSacnUniverseRoute: (state, action) =>
      midiActions.setSacnUniverseRoute(state.device, action),
    setAudioInputSettings: (state, action) =>
      midiActions.setAudioInputSettings(state.device, action),
    setAudioInputEnabled: (state, action) =>
      midiActions.setAudioInputEnabled(state.device, action),
    setAudioInputDeviceId: (state, action) =>
      midiActions.setAudioInputDeviceId(state.device, action),
    setAudioInputGain: (state, action) =>
      midiActions.setAudioInputGain(state.device, action),
    setAudioInputAutoGainControl: (state, action) =>
      midiActions.setAudioInputAutoGainControl(state.device, action),
    setAudioBeatClockEnabled: (state, action) =>
      midiActions.setAudioBeatClockEnabled(state.device, action),
    setMidiClockBpmEnabled: (state, action) =>
      midiActions.setMidiClockBpmEnabled(state.device, action),
    setMidiClockOutEnabled: (state, action) =>
      midiActions.setMidiClockOutEnabled(state.device, action),
    setOscEnabled: (state, action) =>
      midiActions.setOscEnabled(state.device, action),
    setOscPort: (state, action) =>
      midiActions.setOscPort(state.device, action),
    setOscSendEnabled: (state, action) =>
      midiActions.setOscSendEnabled(state.device, action),
    setOscSendHost: (state, action) =>
      midiActions.setOscSendHost(state.device, action),
    setOscSendPort: (state, action) =>
      midiActions.setOscSendPort(state.device, action),
    setLinkEnabled: (state, action) =>
      midiActions.setLinkEnabled(state.device, action),
    setLinkStartStopSyncEnabled: (state, action) =>
      midiActions.setLinkStartStopSyncEnabled(state.device, action),
    setLinkRole: (state, action) =>
      midiActions.setLinkRole(state.device, action),
    setProDjLinkEnabled: (state, action) =>
      midiActions.setProDjLinkEnabled(state.device, action),
    setProDjLinkFollow: (state, action) =>
      midiActions.setProDjLinkFollow(state.device, action),
    setAudioBeatSensitivity: (state, action) =>
      midiActions.setAudioBeatSensitivity(state.device, action),
    setAudioBeatMinIntervalMs: (state, action) =>
      midiActions.setAudioBeatMinIntervalMs(state.device, action),
    setAudioBpmSmoothing: (state, action) =>
      midiActions.setAudioBpmSmoothing(state.device, action),
    setAudioEnergySmoothing: (state, action) =>
      midiActions.setAudioEnergySmoothing(state.device, action),
    setAudioEnergyDynamics: (state, action) =>
      midiActions.setAudioEnergyDynamics(state.device, action),
    setAudioEnergyRhythmBias: (state, action) =>
      midiActions.setAudioEnergyRhythmBias(state.device, action),
    setAudioBeatTapHint: (state, action) =>
      midiActions.setAudioBeatTapHint(state.device, action),
    clearAudioBeatTapHint: (state) => midiActions.clearAudioBeatTapHint(state.device),
    setAudioBpmRangePreset: (state, action) =>
      midiActions.setAudioBpmRangePreset(state.device, action),
    setAudioBpmRangeCustom: (state, action) =>
      midiActions.setAudioBpmRangeCustom(state.device, action),
    setAtmosOn: (state, action) =>
      midiActions.setAtmosOn(state.device, action),
    setAtmosArmed: (state, action) =>
      midiActions.setAtmosArmed(state.device, action),
    setAtmosEStop: (state, action) =>
      midiActions.setAtmosEStop(state.device, action),
    setAtmosPyro: (state, action) =>
      midiActions.setAtmosPyro(state.device, action),
    setAtmosLevelCap: (state, action) =>
      midiActions.setAtmosLevelCap(state.device, action),
    ensureAtmosFxtrConfig: (
      state,
      action: PayloadAction<string>
    ) => midiActions.ensureAtmosFxtrConfig(state.device, action),
    removeAtmosFxtr: (state, action: PayloadAction<string>) =>
      midiActions.removeAtmosFxtr(state.device, action),
    selectAtmosFxtr: (
      state,
      action: PayloadAction<string | null>
    ) => midiActions.selectAtmosFxtr(state.device, action),
    patchAtmosFxtr: (
      state,
      action: PayloadAction<{
        fixtureId: string
        patch: Partial<Omit<AtmosFxtrConfig, 'fixtureId' | 'source' | 'auxChannels'>>
      }>
    ) => midiActions.patchAtmosFxtr(state.device, action),
    setAtmosFxtrGroup: (
      state,
      action: PayloadAction<{
        fixtureId: string
        groupName: string
      }>
    ) => midiActions.setAtmosFxtrGroup(state.device, action),
    patchAtmosTrigCh: (
      state,
      action: PayloadAction<{
        fixtureId: string
        channelNumber: number
        patch: Partial<AtmosTrigChConfig>
      }>
    ) => midiActions.patchAtmosTrigCh(state.device, action),
    patchAtmosLevelCh: (
      state,
      action: PayloadAction<{
        fixtureId: string
        channelNumber: number
        patch: Partial<AtmosLevelChConfig>
      }>
    ) => midiActions.patchAtmosLevelCh(state.device, action),
  },
})

export const {
  setMaster,
  setGroupIntensity,
  setGroupIntensityMap,
  resetGroupIntensities,

  // PERFORMANCE BANK
  setPerformanceEditUnlocked,
  setPerformanceCellSize,
  setPerformanceGridSize,
  addPerformanceControl,
  removePerformanceControl,
  movePerformanceControl,
  renamePerformanceControl,
  setPerformanceControlColor,
  setPerformanceControlValue,
  firePerformancePad,
  setPerformanceOscOut,
  addPerformanceRoute,
  removePerformanceRoute,
  clearPerformanceRoute,

  // LIGHT & VISUAL SCENES
  setAutoSceneEnabled,
  setAutoSceneBombacity,
  setAutoScenePeriod,
  setAutoSceneMatchAudioEnergy,
  setAutoSceneEnergyMatchEnabled,
  newScene,
  addVjLooks,
  removeScene,
  setActiveScene,
  setActiveSceneIndex,
  setActiveSceneBombacity,
  setActiveSceneAutoEnabled,
  setActiveSceneName,
  reorderScene,
  copyActiveScene,
  sortScenesByBombacity,
  autoBombacity,

  // LIGHT SCENES
  resetLightScenes,
  setBaseParams,
  deleteBaseParams,
  incrementBaseParams,
  setModulatorShape,
  setModulatorAudioConfig,
  setModulatorWaveConfig,
  setPeriod,
  incrementPeriod,
  incrementModulator,
  addModulator,
  removeModulator,
  setModulation,
  setModManualAnchor,
  setSplitModShaping,
  resetModulator,
  setRandomizer,
  setChase,
  setColorOrgan,
  addSplitScene,
  ensureSplitSceneForGroup,
  ensureSplitScenesForGroups,
  removeSplitSceneByIndex,
  removeDedicatedSplitSceneForGroup,
  restoreSplitSceneForGroup,

  setSceneGroup,
  clearVisualizerGroupFiltersFromSplits,
  addOneShot,
  removeOneShot,
  setOneShotEditing,
  setOneShotName,
  setOneShotBeats,
  triggerOneShot,
  commitGeneratedOneShots,

  // VISUAL SCENES
  resetVisualScenes,
  setVisualSceneConfig,
  setVisualProjectionMapping,
  setAllVisualScenesProjectionMapping,
  setActiveVisualSceneTransition,

  // MIDI
  midiListen,
  keyboardListen,
  clearKeyboardListening,
  midiSetKeyboardLearnMode,
  midiSetMidiOutLearnMode,
  setMidiOutAction,
  removeMidiOutAction,
  setKeyboardShortcut,
  removeKeyboardChord,
  clearButtonMapping,
  midiSetButtonAction,
  midiSetIsEditing,
  midiSetSliderAction,
  setDmxConnectable,
  setMidiConnectable,
  setMidiOutConnectable,
  removeMidiAction,
  setArtNetConnectable,
  setOpenDmxRefreshRateHz,
  setUniverseCount,
  setDmxDeviceUniverse,
  clearDmxDeviceUniverse,
  setDmxUsbWidgetProtocol,
  setArtNetUniverseRoute,
  setSacnEnabled,
  setSacnPriority,
  setSacnUniverseRoute,
  setAudioInputSettings,
  setAudioInputEnabled,
  setAudioInputDeviceId,
  setAudioInputGain,
  setAudioInputAutoGainControl,
  setAudioBeatClockEnabled,
  setMidiClockBpmEnabled,
  setMidiClockOutEnabled,
  setOscEnabled,
  setOscPort,
  setOscSendEnabled,
  setOscSendHost,
  setOscSendPort,
  setLinkEnabled,
  setLinkStartStopSyncEnabled,
  setLinkRole,
  setProDjLinkEnabled,
  setProDjLinkFollow,
  setAudioBeatSensitivity,
  setAudioBeatMinIntervalMs,
  setAudioBpmSmoothing,
  setAudioEnergySmoothing,
  setAudioEnergyDynamics,
  setAudioEnergyRhythmBias,
  setAudioBeatTapHint,
  clearAudioBeatTapHint,
  setAudioBpmRangePreset,
  setAudioBpmRangeCustom,
  setAtmosOn,
  setAtmosArmed,
  setAtmosEStop,
  setAtmosPyro,
  setAtmosLevelCap,
  ensureAtmosFxtrConfig,
  removeAtmosFxtr,
  selectAtmosFxtr,
  patchAtmosFxtr,
  setAtmosFxtrGroup,
  patchAtmosTrigCh,
  patchAtmosLevelCh,
} = scenesSlice.actions

export default scenesSlice.reducer

