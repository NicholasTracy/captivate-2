import { useDmxSelector, useBaseParam } from '../redux/store'
import {
  isRangeMotionChannel,
  RangeMotionChannelType,
} from '../../shared/dmxFixtures'
import ParamSlider from './ParamSlider'
import { paramDisplayName } from '../../shared/params'
import { opticsParamKey } from '../../shared/opticsParams'

interface Props {
  splitIndex: number
  motionType: RangeMotionChannelType
  fixtureTypeId?: string
  paramKey?: string
  controlLabel?: string
}

export default function RangeMotionControl({
  splitIndex,
  motionType,
  fixtureTypeId,
  paramKey,
  controlLabel,
}: Props) {
  const resolvedParamKey =
    paramKey ??
    (fixtureTypeId !== undefined
      ? opticsParamKey(motionType, fixtureTypeId)
      : motionType)

  const labelInfo = useDmxSelector((dmx) => {
    let hasChannels = false
    let bipolar = false
    const typeIds =
      fixtureTypeId !== undefined && fixtureTypeId.length > 0
        ? [fixtureTypeId]
        : dmx.fixtureTypes

    for (const typeId of typeIds) {
      const fixtureType = dmx.fixtureTypesByID[typeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        const leaves =
          channel.type === 'split'
            ? channel.ranges.map((range) => range.channel)
            : [channel]
        for (const leaf of leaves) {
          if (leaf.type !== motionType) continue
          hasChannels = true
          if (
            isRangeMotionChannel(leaf) &&
            leaf.stop !== null &&
            leaf.stop !== undefined
          ) {
            bipolar = true
          }
        }
      }
    }
    const baseLabel = controlLabel ?? paramDisplayName(motionType)
    return { hasChannels, bipolar, baseLabel }
  })

  const baseValue = useBaseParam(resolvedParamKey, splitIndex)

  if (!labelInfo.hasChannels || baseValue === undefined) return null

  const label = labelInfo.bipolar
    ? `${labelInfo.baseLabel} (dir/speed)`
    : `${labelInfo.baseLabel} (speed)`

  return (
    <ParamSlider
      param={resolvedParamKey}
      splitIndex={splitIndex}
      label={label}
    />
  )
}
