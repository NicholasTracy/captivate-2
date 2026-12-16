import { useDmxSelector, useBaseParam } from '../redux/store'
import {
  fixtureChannelLeafChannels,
  preferredSplitRangeLabel,
} from '../../shared/dmxFixtures'
import ParamSlider from './ParamSlider'

interface Props {
  splitIndex: number
}

export default function FocusControl({ splitIndex }: Props) {
  const labelInfo = useDmxSelector((dmx) => {
    let hasFocusChannels = false
    for (const fixtureTypeId of dmx.fixtureTypes) {
      const fixtureType = dmx.fixtureTypesByID[fixtureTypeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        for (const leaf of fixtureChannelLeafChannels(channel)) {
          if (leaf.type === 'focus') {
            hasFocusChannels = true
            break
          }
        }
        if (hasFocusChannels) break
      }
      if (hasFocusChannels) break
    }
    return {
      hasFocusChannels,
      label: preferredSplitRangeLabel(
        dmx.fixtureTypesByID,
        dmx.fixtureTypes,
        'focus',
        'Focus'
      ),
    }
  })

  const baseFocus = useBaseParam('focus', splitIndex)

  if (!labelInfo.hasFocusChannels || baseFocus === undefined) return null

  return (
    <ParamSlider
      param="focus"
      splitIndex={splitIndex}
      label={labelInfo.label}
    />
  )
}
