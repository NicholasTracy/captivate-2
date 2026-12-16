import { useDmxSelector, useBaseParam } from '../redux/store'
import { fixtureChannelLeafChannels } from '../../shared/dmxFixtures'
import ParamSlider from './ParamSlider'
import { opticsParamKey } from '../../shared/opticsParams'

interface Props {
  splitIndex: number
  fixtureTypeId?: string
  paramKey?: string
  controlLabel?: string
}

export default function FocusControl({
  splitIndex,
  fixtureTypeId,
  paramKey,
  controlLabel = 'Focus',
}: Props) {
  const resolvedParamKey =
    paramKey ??
    (fixtureTypeId !== undefined
      ? opticsParamKey('focus', fixtureTypeId)
      : 'focus')

  const hasFocusChannels = useDmxSelector((dmx) => {
    const typeIds =
      fixtureTypeId !== undefined && fixtureTypeId.length > 0
        ? [fixtureTypeId]
        : dmx.fixtureTypes
    for (const typeId of typeIds) {
      const fixtureType = dmx.fixtureTypesByID[typeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        for (const leaf of fixtureChannelLeafChannels(channel)) {
          if (leaf.type === 'focus') {
            return true
          }
        }
      }
    }
    return false
  })

  const baseFocus = useBaseParam(resolvedParamKey, splitIndex)

  if (!hasFocusChannels || baseFocus === undefined) return null

  return (
    <ParamSlider
      param={resolvedParamKey}
      splitIndex={splitIndex}
      label={controlLabel}
    />
  )
}
