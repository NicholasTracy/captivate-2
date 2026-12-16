import { useDmxSelector, useBaseParam } from '../redux/store'
import {
  fixtureChannelLeafChannels,
  isRangeMotionChannel,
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
  const hasChannels = useDmxSelector((dmx) => {
    for (const fixtureTypeId of dmx.fixtureTypes) {
      const fixtureType = dmx.fixtureTypesByID[fixtureTypeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        for (const leaf of fixtureChannelLeafChannels(channel)) {
          if (leaf.type === motionType) {
            return true
          }
        }
      }
    }
    return false
  })

  const bipolar = useDmxSelector((dmx) => {
    for (const fixtureTypeId of dmx.fixtureTypes) {
      const fixtureType = dmx.fixtureTypesByID[fixtureTypeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        for (const leaf of fixtureChannelLeafChannels(channel)) {
          if (isRangeMotionChannel(leaf) && leaf.type === motionType) {
            if (leaf.stop !== null && leaf.stop !== undefined) {
              return true
            }
          }
        }
      }
    }
    return false
  })

  const baseValue = useBaseParam(paramKey, splitIndex)

  if (!hasChannels || baseValue === undefined) return null

  const label = bipolar
    ? `${paramDisplayName(paramKey)} (dir/speed)`
    : `${paramDisplayName(paramKey)} (speed)`

  return <ParamSlider param={paramKey} splitIndex={splitIndex} label={label} />
}
