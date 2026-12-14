import { useMemo } from 'react'
import type { AudioEngineMetrics } from '../../shared/audioEngine'
import {
  getAutoSceneTargetEnergy,
  resolveLightAutoSceneCueId,
} from '../../shared/autoScene'
import { useControlSelector } from '../redux/store'
import { useRealtimeSelector } from '../redux/realtimeStore'

/** Cue highlight only depends on whether audio energy matching can read the level. */
function cueAudioEqual(a: AudioEngineMetrics, b: AudioEngineMetrics): boolean {
  return a.enabled === b.enabled && a.energyLevel === b.energyLevel
}

/** Active auto cue target scene id for light scenes (null if none / same as active). */
export function useLightAutoSceneCueId(): string | null {
  const lightAuto = useControlSelector((control) => control.light.auto)
  const lightScenes = useControlSelector((control) => control.light)
  const audio = useRealtimeSelector(
    (state) => state.audio,
    cueAudioEqual
  ) as AudioEngineMetrics

  return useMemo(() => {
    const targetEnergy = getAutoSceneTargetEnergy(lightAuto, audio)
    return resolveLightAutoSceneCueId(lightScenes, targetEnergy)
  }, [lightAuto, lightScenes, audio])
}
