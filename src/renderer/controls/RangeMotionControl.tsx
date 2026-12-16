import { useDmxSelector, useBaseParam } from '../redux/store'
import {
  isRangeMotionChannel,
  preferredSplitRangeLabel,
  RangeMotionChannelType,
} from '../../shared/dmxFixtures'
import ParamSlider from './ParamSlider'
import { paramDisplayName } from '../../shared/params'

interface Props {
  splitIndex: number
  motionType: RangeMotionChannelType
}

export default function RangeMotionControl({ splitIndex, motionType }: Props) {
  const paramKey = motionType
  const labelInfo = useDmxSelector((dmx) => {
    let hasChannels = false
    let bipolar = false
    for (const fixtureTypeId of dmx.fixtureTypes) {
      const fixtureType = dmx.fixtureTypesByID[fixtureTypeId]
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
    const fallback = paramDisplayName(paramKey)
    const baseLabel = preferredSplitRangeLabel(
      dmx.fixtureTypesByID,
      dmx.fixtureTypes,
      motionType,
      fallback
    )
    return { hasChannels, bipolar, baseLabel }
  })

  const baseValue = useBaseParam(paramKey, splitIndex)

  if (!labelInfo.hasChannels || baseValue === undefined) return null

  const label = labelInfo.bipolar
    ? `${labelInfo.baseLabel} (dir/speed)`
    : `${labelInfo.baseLabel} (speed)`

  return <ParamSlider param={paramKey} splitIndex={splitIndex} label={label} />
}
