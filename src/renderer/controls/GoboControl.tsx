import type { CSSProperties } from 'react'
import styled from 'styled-components'
import { useDispatch } from 'react-redux'
import { useBaseParam, useDmxSelector } from '../redux/store'
import { useRealtimeSelector } from '../redux/realtimeStore'
import { setBaseParams } from '../redux/controlSlice'
import SliderBase from '../base/SliderBase'
import SliderCursor from '../base/SliderCursor'
import ManualSliderCursor from './ManualSliderCursor'
import { SliderMidiOverlay } from '../base/MidiOverlay'
import { makeSetBaseParamAction } from '../redux/deviceState'
import { indexArray } from '../../shared/util'
import ParamXButton from './ParamXButton'
import { fixtureChannelLeafChannels } from '../../shared/dmxFixtures'
import { opticsParamKey } from '../../shared/opticsParams'
import {
  SPLIT_CONTROL_MARGIN_RIGHT,
  SPLIT_CONTROL_X_SLOT,
} from './splitControlSpacing'

interface Props {
  splitIndex: number
  /** When set, slots/labels come only from this fixture type. */
  fixtureTypeId?: string
  /** Param key to read/write (`gobo` or `gobo@<typeId>`). */
  paramKey?: string
  controlLabel?: string
}

const sliderRadius = 0.4

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value < 0) return 0
  if (value > 1) return 1
  return value
}

function getDetentIndex(value: number, slotCount: number): number {
  if (slotCount <= 1) return 0
  const normalized = clamp01(value)
  return Math.max(0, Math.min(slotCount - 1, Math.round(normalized * (slotCount - 1))))
}

function snapToDetent(value: number, slotCount: number): number {
  if (slotCount <= 1) return 0
  return getDetentIndex(value, slotCount) / (slotCount - 1)
}

export default function GoboControl({
  splitIndex,
  fixtureTypeId,
  paramKey,
  controlLabel = 'Gobo',
}: Props) {
  const dispatch = useDispatch()
  const resolvedParamKey =
    paramKey ??
    (fixtureTypeId !== undefined
      ? opticsParamKey('gobo', fixtureTypeId)
      : 'gobo')

  const { slotCount, labels } = useDmxSelector((dmx) => {
    let maxSlots = 0
    let selectedLabels: string[] = []
    const typeIds =
      fixtureTypeId !== undefined && fixtureTypeId.length > 0
        ? [fixtureTypeId]
        : dmx.fixtureTypes

    for (const typeId of typeIds) {
      const fixtureType = dmx.fixtureTypesByID[typeId]
      if (fixtureType === undefined) continue
      for (const channel of fixtureType.channels) {
        for (const leaf of fixtureChannelLeafChannels(channel)) {
          if (leaf.type !== 'goboMap') continue

          const channelSlotCount = Math.max(1, leaf.gobos.length)
          if (channelSlotCount > maxSlots) {
            maxSlots = channelSlotCount
            selectedLabels = leaf.gobos.map((gobo, index) => {
              const trimmedName = gobo.name.trim()
              return trimmedName.length > 0 ? trimmedName : `Gobo ${index + 1}`
            })
          }
        }
      }
    }

    return {
      slotCount: maxSlots,
      labels: selectedLabels,
    }
  })

  const baseGobo = useBaseParam(resolvedParamKey, splitIndex)
  const outputGobo = useRealtimeSelector(
    (state) => state.splitStates[splitIndex]?.outputParams?.[resolvedParamKey]
  )

  if (slotCount === 0 || baseGobo === undefined) return null

  const snappedBase = snapToDetent(baseGobo, slotCount)
  const snappedOutput = snapToDetent(outputGobo ?? snappedBase, slotCount)
  const selectedIndex = getDetentIndex(snappedBase, slotCount)
  const selectedLabel = labels[selectedIndex] ?? `Gobo ${selectedIndex + 1}`

  const onChange = (nextValue: number) => {
    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          [resolvedParamKey]: snapToDetent(nextValue, slotCount),
        },
      })
    )
  }

  const wrapperStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '180px',
    minHeight: '180px',
    marginRight: SPLIT_CONTROL_MARGIN_RIGHT,
    position: 'relative',
    paddingLeft: '1.25rem',
    paddingRight: SPLIT_CONTROL_X_SLOT,
    boxSizing: 'border-box',
  }

  const content = (
    <>
      <ParamXButton splitIndex={splitIndex} params={[resolvedParamKey]} />
      <SideLabel aria-hidden>{controlLabel}</SideLabel>
      <div
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          alignSelf: 'stretch',
          width: '100%',
        }}
        title={selectedLabel}
      >
        <SliderBase orientation="vertical" radius={sliderRadius} onChange={onChange}>
          <Detents slotCount={slotCount} />
          <SliderCursor
            orientation="vertical"
            value={snappedOutput}
            radius={sliderRadius}
            color="#7befff99"
          />
          <ManualSliderCursor
            orientation="vertical"
            param={resolvedParamKey}
            splitIndex={splitIndex}
            value={snappedBase}
            radius={sliderRadius}
            color="#fff"
            border
          />
        </SliderBase>
      </div>
      <SelectedLabel title={selectedLabel}>{selectedLabel}</SelectedLabel>
    </>
  )

  return (
    <SliderMidiOverlay
      action={makeSetBaseParamAction(splitIndex, resolvedParamKey)}
      style={wrapperStyle}
    >
      {content}
    </SliderMidiOverlay>
  )
}

function Detents({ slotCount }: { slotCount: number }) {
  if (slotCount <= 1) return null

  return (
    <>
      {indexArray(slotCount).map((index) => {
        const ratio = slotCount <= 1 ? 0 : index / (slotCount - 1)
        return <Detent key={index} style={{ bottom: `${ratio * 100}%` }} />
      })}
    </>
  )
}

const SideLabel = styled.div`
  position: absolute;
  left: 0;
  top: 50%;
  transform: translate(-10%, -50%) rotate(-90deg);
  transform-origin: center center;
  font-size: 0.66rem;
  font-weight: 600;
  letter-spacing: 0.015em;
  color: ${(props) => props.theme.colors.text.primary};
  pointer-events: none;
  white-space: nowrap;
`

const Detent = styled.div`
  position: absolute;
  left: -0.15rem;
  right: -0.15rem;
  height: 1px;
  background: #ffffff55;
  transform: translateY(0.4rem);
  pointer-events: none;
`

const SelectedLabel = styled.div`
  position: absolute;
  left: 1.25rem;
  right: 0;
  bottom: 0.08rem;
  font-size: 0.58rem;
  color: ${(props) => props.theme.colors.text.secondary};
  text-align: center;
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
`
