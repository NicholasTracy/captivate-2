import { useEffect, useMemo } from 'react'
import { useDispatch } from 'react-redux'
import {
  useActiveLightScene,
  useControlSelector,
  useDeviceSelector,
  useDmxSelector,
  useTypedSelector,
} from 'renderer/redux/store'
import {
  clearVisualizerGroupFiltersFromSplits,
  ensureSplitSceneForGroup,
  removeSplitSceneByIndex,
  restoreSplitSceneForGroup,
  removeAtmosFxtr,
} from 'renderer/redux/controlSlice'
import { universeHasMovers } from '../../shared/dmxFixtures'
import { listAtmosFxtrs, universeHasAtmospherics } from '../../shared/atmosphericsMapping'
import { LightScene_t, SplitScene_t } from '../../shared/Scenes'
import { normalizeChaseOptions } from '../../shared/chase'
import { normalizeColorOrganOptions } from '../../shared/colorOrgan'
import { isDedicatedGroupSplit } from '../scenes/splitUiVisibility'
import { isObsoleteLaserGroupName } from '../../shared/fixtureGroups'
import {
  LOTUS_LANTERN_GROUP_NAME,
  lotusLanternAutoSplitNeedsDedication,
} from '../../shared/lotusLantern/state'

type AutoManagedGroupState = {
  group: string
  present: boolean
  defaultParams?: { [key: string]: number }
  removeParams?: string[]
  /** When false, closing the window removes the split but reopening does not auto-create it. */
  autoCreate?: boolean
}

interface CachedAutoSplit {
  splitScene: SplitScene_t
  splitModulations: Array<{ [key: string]: number | undefined }>
}

type AutoSplitCacheByScene = {
  [sceneId: string]: {
    [group: string]: CachedAutoSplit | undefined
  }
}

const autoSplitSessionCache: AutoSplitCacheByScene = {}

function createSplitSnapshot(
  scene: LightScene_t,
  splitIndex: number
): CachedAutoSplit | null {
  const splitScene = scene.splitScenes[splitIndex]
  if (splitScene === undefined) return null
  return {
    splitScene: {
      baseParams: { ...splitScene.baseParams },
      randomizer: { ...splitScene.randomizer },
      chase: { ...(splitScene.chase ?? normalizeChaseOptions({})) },
      colorOrgan: normalizeColorOrganOptions(splitScene.colorOrgan),
      groups: { ...splitScene.groups },
      ...(splitScene.splitModShaping !== undefined
        ? { splitModShaping: { ...splitScene.splitModShaping } }
        : {}),
    },
    splitModulations: scene.modulators.map((modulator) => ({
      ...(modulator.splitModulations[splitIndex] ?? {}),
    })),
  }
}

export default function AutoManagedSplitSync() {
  const dispatch = useDispatch()
  const activeScene = useControlSelector((scenes) => scenes.light.active)
  const activeLightScene = useActiveLightScene((scene) => scene)
  const videoEnabled = useTypedSelector((state) => state.gui.videoEnabled)
  const activePage = useTypedSelector((state) => state.gui.activePage)
  const dmx = useDmxSelector((state) => state)
  const atmosSettings = useDeviceSelector(
    (state) => state.connectionSettings.atmos
  )
  const hasMovers = useMemo(
    () => universeHasMovers(dmx.universe, dmx.fixtureTypesByID),
    [dmx.fixtureTypesByID, dmx.universe]
  )
  const hasAtmospherics = useMemo(
    () => universeHasAtmospherics(dmx.universe, dmx.fixtureTypesByID),
    [dmx.fixtureTypesByID, dmx.universe]
  )
  const hasLedFixtures = useMemo(
    () => dmx.led.ledFixtures.length > 0,
    [dmx.led.ledFixtures.length]
  )
  const lotusLanternEnabled = useTypedSelector(
    (state) => state.gui.lotusLanternEnabled
  )
  const hasLotusLanternToys = useMemo(
    () =>
      lotusLanternEnabled && (dmx.lotusLantern?.toys.length ?? 0) > 0,
    [dmx.lotusLantern?.toys.length, lotusLanternEnabled]
  )

  const autoManagedGroupStates = useMemo((): AutoManagedGroupState[] => {
    return [
      {
        group: 'Movers',
        present: hasMovers,
        defaultParams: {
          xAxis: 0.5,
          yAxis: 0.5,
          moverSpread: 0,
          moverMirrorX: 0,
          moverMirrorY: 0,
          moverMode: 0,
          focus: 0.5,
          prism: 0,
        },
      },
      {
        group: 'Atmosphere',
        present: hasAtmospherics,
        defaultParams: {
          atmosFxtrOnOff: 0.5,
          atmosFxtrLevel: 1,
        },
      },
      {
        group: 'LEDs',
        present: hasLedFixtures,
        defaultParams: {
          hue: 0.5,
          saturation: 0.5,
          brightness: 0.5,
          white: 0,
        },
        removeParams: ['warmWhite', 'amber', 'uv'],
      },
      {
        group: LOTUS_LANTERN_GROUP_NAME,
        present: hasLotusLanternToys,
        defaultParams: {
          hue: 0.5,
          saturation: 0.5,
          brightness: 0.5,
        },
        removeParams: ['warmWhite', 'amber', 'uv', 'white'],
      },
      {
        group: 'Visualizer',
        present: videoEnabled,
      },
    ]
  }, [
    hasAtmospherics,
    hasLedFixtures,
    hasLotusLanternToys,
    hasMovers,
    videoEnabled,
  ])

  useEffect(() => {
    if (activePage === 'OneShots') return
    const scene = activeLightScene
    if (scene === undefined) return

    // Laser authoring was removed; drop blank dedicated splits left in old projects.
    for (let i = scene.splitScenes.length - 1; i >= 1; i--) {
      const split = scene.splitScenes[i]
      if (split === undefined) continue
      const includes = Object.entries(split.groups).filter(
        ([, included]) => included === true
      )
      if (
        includes.length === 1 &&
        isObsoleteLaserGroupName(includes[0]![0])
      ) {
        dispatch(removeSplitSceneByIndex(i))
        return
      }
    }

    const cacheByGroup =
      autoSplitSessionCache[activeScene] ??
      (autoSplitSessionCache[activeScene] = {})
    let didMutate = false

    for (const groupState of autoManagedGroupStates) {
      const splitIndex = scene.splitScenes.findIndex(
        (split) => split.groups[groupState.group] === true
      )
      if (groupState.present) {
        const cached = cacheByGroup[groupState.group]
        if (cached !== undefined && splitIndex < 0) {
          if (groupState.autoCreate !== false) {
            dispatch(
              restoreSplitSceneForGroup({
                group: groupState.group,
                splitScene: cached.splitScene,
                splitModulations: cached.splitModulations,
              })
            )
            didMutate = true
            break
          }
          delete cacheByGroup[groupState.group]
        }
        if (cached !== undefined && splitIndex >= 0) {
          delete cacheByGroup[groupState.group]
        }

        if (splitIndex < 0 && groupState.autoCreate !== false) {
          dispatch(
            ensureSplitSceneForGroup({
              group: groupState.group,
              defaultParams:
                groupState.defaultParams === undefined
                  ? undefined
                  : { ...groupState.defaultParams },
              removeParams: groupState.removeParams,
            })
          )
          didMutate = true
          break
        }
        if (
          groupState.group === LOTUS_LANTERN_GROUP_NAME &&
          splitIndex >= 0 &&
          lotusLanternAutoSplitNeedsDedication(
            scene.splitScenes[splitIndex]?.groups
          )
        ) {
          dispatch(
            ensureSplitSceneForGroup({
              group: groupState.group,
              defaultParams:
                groupState.defaultParams === undefined
                  ? undefined
                  : { ...groupState.defaultParams },
              removeParams: groupState.removeParams,
            })
          )
          didMutate = true
          break
        }
        continue
      }

      if (splitIndex < 0) continue

      const splitScene = scene.splitScenes[splitIndex]
      if (
        splitScene === undefined ||
        !isDedicatedGroupSplit(splitScene.groups, groupState.group)
      ) {
        continue
      }

      const snapshot = createSplitSnapshot(scene, splitIndex)
      if (snapshot !== null) {
        cacheByGroup[groupState.group] = snapshot
      }
      dispatch(removeSplitSceneByIndex(splitIndex))
      didMutate = true
      break
    }

    if (didMutate) {
      return
    }

    const moversState = autoManagedGroupStates.find(
      (groupState) => groupState.group === 'Movers'
    )
    if (moversState?.present && moversState.defaultParams !== undefined) {
      const moversSplitIndex = scene.splitScenes.findIndex(
        (split) => split.groups.Movers === true
      )
      if (moversSplitIndex >= 0) {
        const split = scene.splitScenes[moversSplitIndex]
        const needsDefaults = Object.entries(moversState.defaultParams).some(
          ([param, value]) => split.baseParams[param] === undefined && value !== undefined
        )
        if (needsDefaults) {
          dispatch(
            ensureSplitSceneForGroup({
              group: 'Movers',
              defaultParams: { ...moversState.defaultParams },
            })
          )
          return
        }
      }
    }

    if (!videoEnabled) {
      const hasVisualizerFilter = scene.splitScenes.some(
        (split) => split.groups?.Visualizer !== undefined
      )
      if (hasVisualizerFilter) {
        dispatch(clearVisualizerGroupFiltersFromSplits())
      }
    }
  }, [
    activeLightScene,
    activePage,
    activeScene,
    autoManagedGroupStates,
    dispatch,
    videoEnabled,
  ])

  useEffect(() => {
    const mappedFixtureIds = new Set(
      listAtmosFxtrs(dmx).map((fixture) => fixture.fixtureId)
    )
    for (const fixtureId of Object.keys(atmosSettings.fixtures)) {
      if (!mappedFixtureIds.has(fixtureId)) {
        dispatch(removeAtmosFxtr(fixtureId))
      }
    }
  }, [atmosSettings.fixtures, dmx, dispatch])

  return null
}

