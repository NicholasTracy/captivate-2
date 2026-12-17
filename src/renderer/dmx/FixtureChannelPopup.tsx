import { useEffect, useRef } from 'react'
import styled from 'styled-components'
import { useDispatch } from 'react-redux'
import { IconButton } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import RemoveIcon from '@mui/icons-material/Remove'
import Select from '../base/Select'
import {
  FixtureChannel,
  channelTypes,
  initFixtureChannel,
  ChannelType,
  AxisDir,
  axisDirList,
  axisDirName,
  DMX_MAX_VALUE,
  DMX_MIN_VALUE,
  nonSplitChannelTypes,
  LeafFixtureChannel,
  SplitChannelRange,
  initChannelSplitFromChannel,
  initSplitChannelRange,
  applyAbsoluteRangeBounds,
  isRangeMotionChannel,
  initChannelRangeMotion,
} from '../../shared/dmxFixtures'
import NumberField from '../base/NumberField'
import Input from '../base/Input'
import { editFixtureChannel } from '../redux/dmxSlice'
import { useDmxSelector, useTypedSelector } from '../redux/store'
import {
  clearFixtureChannelPreviewOverride,
  setFixtureChannelPreviewOverride,
} from '../redux/guiSlice'
import {
  defaultFixtureChannelPreviewValue,
  previewValueForChannelChange,
} from '../../shared/fixtureChannelPreview'
import Checkbox from '../base/LabelledCheckbox'
import HSpad, { ColorChannelProps } from 'renderer/base/HSpad'
import { FixtureChannelItemProps } from './FixtureChannelTypes'
import ColorMapChannel from './ColorMapChannel'
import GoboMapChannel from './GoboMapChannel'
import FocusChannel from './FocusChannel'
import PrismMapChannel from './PrismMapChannel'
import RangeMotionChannel from './RangeMotionChannel'
import ColorPicker from 'renderer/base/ColorPicker'
import { inferColorKind } from '../../shared/dmxColors'
import { approximateStandardColor, colorByName } from '../../shared/dmxColors'

interface Props extends FixtureChannelItemProps {
  ch: FixtureChannel
}

const autoColorSequence = [
  'Red',
  'Green',
  'Blue',
  'White',
  'Amber',
  'UV',
] as const

function clampDmxValue(value: number, fallback: number = 0): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(DMX_MAX_VALUE, Math.max(DMX_MIN_VALUE, Math.round(value)))
}

function clampRangeBounds(min: number, max: number): { min: number; max: number } {
  return {
    min: Math.min(clampDmxValue(min), clampDmxValue(max)),
    max: Math.max(clampDmxValue(min), clampDmxValue(max)),
  }
}

export default function FixtureChannelPopup(props: Props) {
  const { ch, fixtureID, channelIndex, channelCount } = props
  const dispatch = useDispatch()
  const channels = useDmxSelector(
    (state) => state.fixtureTypesByID[fixtureID]?.channels ?? []
  )
  const hasAssignedFixture = useDmxSelector((state) =>
    state.universe.some((fixture) => fixture.type === fixtureID)
  )
  const colorMapOverride = useTypedSelector(
    (state) => state.gui.colorMapCalibrationOverride
  )
  const goboMapOverride = useTypedSelector(
    (state) => state.gui.goboMapCalibrationOverride
  )
  const prismMapOverride = useTypedSelector(
    (state) => state.gui.prismMapCalibrationOverride
  )
  const currentPreviewOverride = useTypedSelector(
    (state) => state.gui.fixtureChannelPreviewOverride
  )
  const previousChannelRef = useRef<FixtureChannel | null>(null)
  const previewValueRef = useRef(defaultFixtureChannelPreviewValue(ch))
  const previewFixtureRef = useRef(fixtureID)
  const previewChannelRef = useRef(channelIndex)
  const currentPreviewOverrideRef = useRef(currentPreviewOverride)
  currentPreviewOverrideRef.current = currentPreviewOverride

  // Prefer map-slot calibration overrides when they target this channel.
  // Depend on primitive fields so a new override object with the same values
  // does not re-trigger an unconditional preview dispatch (React #185).
  const mapOverrideDmxValue = (() => {
    for (const override of [colorMapOverride, goboMapOverride, prismMapOverride]) {
      if (
        override !== null &&
        override.fixtureTypeId === fixtureID &&
        override.channelIndex === channelIndex
      ) {
        return override.dmxValue
      }
    }
    return null
  })()

  useEffect(() => {
    if (
      previewFixtureRef.current !== fixtureID ||
      previewChannelRef.current !== channelIndex
    ) {
      previousChannelRef.current = null
      previewValueRef.current = defaultFixtureChannelPreviewValue(ch)
      previewFixtureRef.current = fixtureID
      previewChannelRef.current = channelIndex
    }

    const nextValue = previewValueForChannelChange(
      previousChannelRef.current,
      ch,
      previewValueRef.current
    )
    previousChannelRef.current = ch
    previewValueRef.current = nextValue

    const dmxValue = mapOverrideDmxValue ?? nextValue

    if (!hasAssignedFixture) {
      if (currentPreviewOverrideRef.current !== null) {
        dispatch(clearFixtureChannelPreviewOverride())
      }
      return
    }

    const existing = currentPreviewOverrideRef.current
    if (
      existing?.fixtureTypeId === fixtureID &&
      existing.channelIndex === channelIndex &&
      existing.dmxValue === dmxValue
    ) {
      return
    }

    dispatch(
      setFixtureChannelPreviewOverride({
        fixtureTypeId: fixtureID,
        channelIndex,
        dmxValue,
      })
    )
  }, [
    ch,
    channelIndex,
    dispatch,
    fixtureID,
    hasAssignedFixture,
    mapOverrideDmxValue,
  ])

  useEffect(() => {
    return () => {
      dispatch(clearFixtureChannelPreviewOverride())
    }
  }, [dispatch])

  function isDefaultMasterChannel(channel: FixtureChannel): boolean {
    return (
      channel.type === 'master' &&
      channel.min === DMX_MIN_VALUE &&
      channel.max === DMX_MAX_VALUE &&
      channel.isOnOff === false
    )
  }

  function nextColorChannel(current: FixtureChannel): FixtureChannel {
    if (current.type !== 'color') {
      return initFixtureChannel('color')
    }
    const currentColor = approximateStandardColor(current.color)
    const currentSequenceIndex = autoColorSequence.findIndex(
      (colorName) => colorName === currentColor
    )
    const nextColorName =
      currentSequenceIndex < 0
        ? autoColorSequence[0]
        : autoColorSequence[
            Math.min(currentSequenceIndex + 1, autoColorSequence.length - 1)
          ]
    return {
      type: 'color',
      color: colorByName(nextColorName),
    }
  }

  function suggestNextChannel(current: FixtureChannel): FixtureChannel {
    if (current.type === 'color') {
      return nextColorChannel(current)
    }
    if (current.type === 'split') {
      return initFixtureChannel('split')
    }
    return initFixtureChannel(current.type)
  }

  function seedNextChannelIfApplicable(currentChannel: FixtureChannel) {
    const nextChannelIndex = channelIndex + 1
    if (nextChannelIndex >= channelCount) {
      return
    }
    const nextChannel = channels[nextChannelIndex]
    if (nextChannel === undefined || !isDefaultMasterChannel(nextChannel)) {
      return
    }
    dispatch(
      editFixtureChannel({
        fixtureID,
        channelIndex: nextChannelIndex,
        newChannel: suggestNextChannel(currentChannel),
      })
    )
  }

  return (
    <Content>
      <Row>
        <Info>Type:</Info>
        <ChannelPopupControl>
          <Select
            label="Channel Type"
            val={ch.type}
            items={channelTypes}
            labelForItem={channelTypeLabel}
            onChange={(newType) => {
              const newChannel =
                newType === 'split'
                  ? initChannelSplitFromChannel(ch)
                  : initFixtureChannel(newType)
              dispatch(
                editFixtureChannel({
                  fixtureID: fixtureID,
                  channelIndex: channelIndex,
                  newChannel,
                })
              )
              seedNextChannelIfApplicable(newChannel)
            }}
          />
        </ChannelPopupControl>
      </Row>
      <Fields {...props} />
    </Content>
  )
}

function channelTypeLabel(type: ChannelType): string {
  if (type === 'fxtrTrigger') return 'Fixture trigger (On/Off)'
  if (type === 'fxtrLevel') return 'Fixture level (Volume/Fan)'
  if (type === 'custom') return 'Custom (Optional FX)'
  if (type === 'axis') return 'Axis (Pan/Tilt)'
  if (type === 'colorMap') return 'Color Map'
  if (type === 'goboMap') return 'Gobo Map'
  if (type === 'focus') return 'Focus'
  if (type === 'prismMap') return 'Prism Map'
  if (type === 'rangeRotate') return 'Wheel Rotate'
  if (type === 'rangeShake') return 'Wheel Shake'
  if (type === 'rangeMove') return 'Wheel Move'
  if (type === 'split') return 'Split (Value Ranges)'
  return type[0].toUpperCase() + type.slice(1)
}

function Fields({ ch, fixtureID, channelIndex }: Props) {
  const dispatch = useDispatch()
  const hasAssignedFixture = useDmxSelector((state) =>
    state.universe.some((fixture) => fixture.type === fixtureID)
  )
  const currentPreviewOverride = useTypedSelector(
    (state) => state.gui.fixtureChannelPreviewOverride
  )
  const currentPreviewOverrideRef = useRef(currentPreviewOverride)
  currentPreviewOverrideRef.current = currentPreviewOverride

  function publishPreviewDmx(dmxValue: number) {
    if (!hasAssignedFixture) return
    const value = clampDmxValue(dmxValue)
    const existing = currentPreviewOverrideRef.current
    if (
      existing?.fixtureTypeId === fixtureID &&
      existing.channelIndex === channelIndex &&
      existing.dmxValue === value
    ) {
      return
    }
    dispatch(
      setFixtureChannelPreviewOverride({
        fixtureTypeId: fixtureID,
        channelIndex,
        dmxValue: value,
      })
    )
  }

  function updateChannel(newChannel: FixtureChannel) {
    dispatch(
      editFixtureChannel({
        fixtureID: fixtureID,
        channelIndex: channelIndex,
        newChannel: newChannel,
      })
    )
  }

  function dmxNumberField<Ch extends LeafFixtureChannel, Key extends keyof Ch>(
    channel: Ch,
    field: Key,
    label: string,
    onChange: (nextChannel: LeafFixtureChannel) => void,
    fieldOptions?: {
      onFocus?: () => void
      /** Absolute DMX preview for this field (split-range pass-through). */
      previewDmx?: (dmxValue: number) => void
      min?: number
      max?: number
    }
  ) {
    const previewAbsolute = () => {
      const raw = Number(channel[field])
      fieldOptions?.previewDmx?.(clampDmxValue(raw))
      fieldOptions?.onFocus?.()
    }
    return (
      <NumberField
        // @ts-ignore shared editor helper for mixed channel fields
        val={channel[field]}
        label={label}
        min={fieldOptions?.min ?? DMX_MIN_VALUE}
        max={fieldOptions?.max ?? DMX_MAX_VALUE}
        onFocus={previewAbsolute}
        onMouseDown={previewAbsolute}
        onClick={previewAbsolute}
        onChange={(newVal) => {
          onChange({
            ...channel,
            [field]: newVal,
          })
          fieldOptions?.previewDmx?.(clampDmxValue(newVal))
        }}
      />
    )
  }

  function renderLeafFields(
    channel: LeafFixtureChannel,
    onChange: (nextChannel: LeafFixtureChannel) => void,
    options: {
      compact: boolean
      onPreviewDmxValue?: (dmxValue: number) => void
      valueBand?: { min: number; max: number }
    }
  ) {
    const useRangeBoundsForMinMax = options.compact
    const valueBand = options.valueBand
    const previewDmx = options.onPreviewDmxValue
    const absoluteFieldOpts = previewDmx
      ? {
          previewDmx,
          min: valueBand?.min,
          max: valueBand?.max,
        }
      : undefined

    if (channel.type === 'color') {
      const colorProps: ColorChannelProps = {
        hue: channel.color.hue,
        saturation: channel.color.saturation,
        onChange: (newHue, newSaturation) => {
          onChange({
            type: 'color',
            color: {
              hue: newHue,
              saturation: newSaturation,
              kind: inferColorKind({ hue: newHue, saturation: newSaturation }),
            },
          })
        },
      }

      return (
        <>
          <ColorPicker
            color={channel.color}
            onChange={(newColor) =>
              onChange({
                type: 'color',
                color: newColor,
              })
            }
          />
          <HSpad {...colorProps} />
        </>
      )
    }

    if (channel.type === 'master') {
      const masterMin = valueBand?.min ?? channel.min
      const masterMax = valueBand?.max ?? channel.max
      return (
        <>
          {!useRangeBoundsForMinMax && (
            <>
              {dmxNumberField(channel, 'min', 'Min', onChange, absoluteFieldOpts)}
              <Sp2 />
              {dmxNumberField(channel, 'max', 'Max', onChange, absoluteFieldOpts)}
              <Sp2 />
            </>
          )}
          <Checkbox
            label="On/Off"
            checked={channel.isOnOff}
            onChange={(isOnOff) => {
              onChange({
                ...channel,
                isOnOff,
              })
              previewDmx?.(
                clampDmxValue(isOnOff ? masterMax : masterMin)
              )
            }}
          />
        </>
      )
    }

    if (channel.type === 'strobe') {
      return (
        <>
          {dmxNumberField(
            channel,
            'default_solid',
            'Solid',
            onChange,
            absoluteFieldOpts
          )}
          <Sp2 />
          {dmxNumberField(
            channel,
            'default_strobe',
            'Strobe',
            onChange,
            absoluteFieldOpts
          )}
        </>
      )
    }

    if (channel.type === 'fxtrTrigger') {
      return (
        <>
          <Input
            value={channel.name}
            onChange={(newName) =>
              onChange({
                ...channel,
                name: newName,
              })
            }
          />
          {dmxNumberField(channel, 'off', 'Off', onChange, absoluteFieldOpts)}
          <Sp2 />
          {dmxNumberField(channel, 'on', 'On', onChange, absoluteFieldOpts)}
        </>
      )
    }

    if (channel.type === 'fxtrLevel') {
      return (
        <>
          <Input
            value={channel.name}
            onChange={(newName) =>
              onChange({
                ...channel,
                name: newName,
              })
            }
          />
          {dmxNumberField(
            channel,
            'default',
            'Default',
            onChange,
            absoluteFieldOpts
          )}
          {!useRangeBoundsForMinMax && (
            <>
              <Sp2 />
              {dmxNumberField(channel, 'min', 'Min', onChange, absoluteFieldOpts)}
              <Sp2 />
              {dmxNumberField(channel, 'max', 'Max', onChange, absoluteFieldOpts)}
            </>
          )}
        </>
      )
    }

    if (channel.type === 'axis') {
      return (
        <>
          <Row>
            <Info>Direction:</Info>
            <Select
              label="Direction"
              val={channel.dir}
              items={axisDirList}
              labelForItem={axisDirName}
              onChange={(newAxisDir) =>
                onChange({
                  ...channel,
                  dir: newAxisDir as AxisDir,
                })
              }
            />
          </Row>
          <Checkbox
            label="Fine"
            checked={channel.isFine}
            onChange={(isFine) =>
              onChange({
                ...channel,
                isFine,
              })
            }
          />
          {!channel.isFine && !useRangeBoundsForMinMax && (
            <>
              <Sp2 />
              {dmxNumberField(channel, 'min', 'Min', onChange, absoluteFieldOpts)}
              <Sp2 />
              {dmxNumberField(channel, 'max', 'Max', onChange, absoluteFieldOpts)}
            </>
          )}
        </>
      )
    }

    if (channel.type === 'custom') {
      return (
        <>
          <Input
            value={channel.name}
            onChange={(newName) =>
              onChange({
                ...channel,
                name: newName,
              })
            }
          />
          {dmxNumberField(
            channel,
            'default',
            'Default',
            onChange,
            absoluteFieldOpts
          )}
          <Sp2 />
          <Checkbox
            label="Controllable"
            checked={channel.isControllable}
            onChange={(isControllable) =>
              onChange({
                ...channel,
                isControllable,
              })
            }
          />
          {channel.isControllable && !useRangeBoundsForMinMax && (
            <>
              <Sp2 />
              {dmxNumberField(channel, 'min', 'Min', onChange, absoluteFieldOpts)}
              <Sp2 />
              {dmxNumberField(channel, 'max', 'Max', onChange, absoluteFieldOpts)}
            </>
          )}
        </>
      )
    }

    if (channel.type === 'colorMap') {
      return (
        <ColorMapChannel
          ch={channel}
          fixtureID={fixtureID}
          channelIndex={channelIndex}
          onChange={options.compact ? (newChannel) => onChange(newChannel) : undefined}
          enableCalibrationOverride={!options.compact}
          onPreviewDmxValue={options.onPreviewDmxValue}
          valueBand={valueBand}
        />
      )
    }

    if (channel.type === 'goboMap') {
      return (
        <GoboMapChannel
          ch={channel}
          fixtureID={fixtureID}
          channelIndex={channelIndex}
          onChange={(newChannel) => onChange(newChannel)}
          enableCalibrationOverride={!options.compact}
          onPreviewDmxValue={options.onPreviewDmxValue}
          valueBand={valueBand}
        />
      )
    }

    if (channel.type === 'focus') {
      return (
        <FocusChannel
          ch={channel}
          onChange={(newChannel) => onChange(newChannel)}
          valueBand={valueBand}
          hideMinMax={useRangeBoundsForMinMax}
          onPreviewDmxValue={options.onPreviewDmxValue}
        />
      )
    }

    if (channel.type === 'prismMap') {
      return (
        <PrismMapChannel
          ch={channel}
          fixtureID={fixtureID}
          channelIndex={channelIndex}
          onChange={(newChannel) => onChange(newChannel)}
          enableCalibrationOverride={!options.compact}
          onPreviewDmxValue={options.onPreviewDmxValue}
          valueBand={valueBand}
        />
      )
    }

    if (isRangeMotionChannel(channel)) {
      return (
        <RangeMotionChannel
          ch={channel}
          onChange={(newChannel) => onChange(newChannel)}
          valueBand={valueBand}
          hideMinMax={useRangeBoundsForMinMax}
          onPreviewDmxValue={options.onPreviewDmxValue}
        />
      )
    }

    return null
  }

  if (ch.type === 'split') {
    const ranges = ch.ranges
    const updateRange = (
      index: number,
      nextRange: SplitChannelRange,
      previewDmx?: number,
      options?: { cascadeNeighbors?: boolean }
    ) => {
      let nextRanges = ranges.map((range, rangeIndex) =>
        rangeIndex === index ? nextRange : range
      )

      // Partition the 0–255 channel: next min = previous max + 1 (and vice versa).
      if (options?.cascadeNeighbors === true) {
        if (index + 1 < nextRanges.length) {
          const following = nextRanges[index + 1]!
          const desiredMin = Math.min(DMX_MAX_VALUE, nextRange.max + 1)
          if (following.min !== desiredMin) {
            const followingBounds = clampRangeBounds(
              desiredMin,
              Math.max(desiredMin, following.max)
            )
            nextRanges = nextRanges.map((range, rangeIndex) =>
              rangeIndex === index + 1
                ? {
                    ...following,
                    min: followingBounds.min,
                    max: followingBounds.max,
                    channel: applyAbsoluteRangeBounds(
                      following.channel,
                      followingBounds.min,
                      followingBounds.max
                    ),
                  }
                : range
            )
          }
        }
        if (index > 0) {
          const previous = nextRanges[index - 1]!
          const desiredMax = Math.max(DMX_MIN_VALUE, nextRange.min - 1)
          if (previous.max !== desiredMax) {
            const previousBounds = clampRangeBounds(
              Math.min(previous.min, desiredMax),
              desiredMax
            )
            nextRanges = nextRanges.map((range, rangeIndex) =>
              rangeIndex === index - 1
                ? {
                    ...previous,
                    min: previousBounds.min,
                    max: previousBounds.max,
                    channel: applyAbsoluteRangeBounds(
                      previous.channel,
                      previousBounds.min,
                      previousBounds.max
                    ),
                  }
                : range
            )
          }
        }
      }

      updateChannel({
        ...ch,
        ranges: nextRanges,
      })
      if (previewDmx !== undefined) {
        publishPreviewDmx(previewDmx)
      }
    }

    return (
      <>
        <SectionTitle>Sub-Channels</SectionTitle>
        {ranges.map((range, rangeIndex) => {
          const bounds = clampRangeBounds(range.min, range.max)
          const normalizedRange: SplitChannelRange = {
            ...range,
            min: bounds.min,
            max: bounds.max,
          }
          return (
            <RangeCard key={range.id || `${rangeIndex}`}>
              <RangeHeader>
                <RangeTitle
                  onClick={() => publishPreviewDmx(normalizedRange.min)}
                  title="Preview this range's Min on patched fixtures"
                >{`Range ${rangeIndex + 1}`}</RangeTitle>
                <IconButton
                  size="small"
                  onClick={() => {
                    if (ranges.length <= 1) {
                      return
                    }
                    const nextRanges = ranges.filter((_, i) => i !== rangeIndex)
                    updateChannel({
                      ...ch,
                      ranges: nextRanges,
                    })
                  }}
                  title="Remove split range"
                >
                  <RemoveIcon />
                </IconButton>
              </RangeHeader>
              <Input
                value={normalizedRange.name}
                onChange={(newName) =>
                  updateRange(rangeIndex, {
                    ...normalizedRange,
                    name: newName,
                  })
                }
              />
              <InlineRow>
                <NumberField
                  val={normalizedRange.min}
                  label="Min"
                  min={DMX_MIN_VALUE}
                  max={DMX_MAX_VALUE}
                  onFocus={() => publishPreviewDmx(normalizedRange.min)}
                  onMouseDown={() => publishPreviewDmx(normalizedRange.min)}
                  onClick={() => publishPreviewDmx(normalizedRange.min)}
                  onChange={(nextMin) => {
                    const nextBounds = clampRangeBounds(nextMin, normalizedRange.max)
                    updateRange(
                      rangeIndex,
                      {
                        ...normalizedRange,
                        min: nextBounds.min,
                        max: nextBounds.max,
                        channel: applyAbsoluteRangeBounds(
                          normalizedRange.channel,
                          nextBounds.min,
                          nextBounds.max
                        ),
                      },
                      nextBounds.min,
                      { cascadeNeighbors: true }
                    )
                  }}
                />
                <Sp2 />
                <NumberField
                  val={normalizedRange.max}
                  label="Max"
                  min={DMX_MIN_VALUE}
                  max={DMX_MAX_VALUE}
                  onFocus={() => publishPreviewDmx(normalizedRange.max)}
                  onMouseDown={() => publishPreviewDmx(normalizedRange.max)}
                  onClick={() => publishPreviewDmx(normalizedRange.max)}
                  onChange={(nextMax) => {
                    const nextBounds = clampRangeBounds(normalizedRange.min, nextMax)
                    updateRange(
                      rangeIndex,
                      {
                        ...normalizedRange,
                        min: nextBounds.min,
                        max: nextBounds.max,
                        channel: applyAbsoluteRangeBounds(
                          normalizedRange.channel,
                          nextBounds.min,
                          nextBounds.max
                        ),
                      },
                      nextBounds.max,
                      { cascadeNeighbors: true }
                    )
                  }}
                />
              </InlineRow>
              <Row>
                <Info>Sub-Type:</Info>
                <Select
                  label="Sub-Channel Type"
                  val={normalizedRange.channel.type}
                  items={nonSplitChannelTypes}
                  labelForItem={channelTypeLabel}
                  onChange={(nextType) => {
                    const nextLeaf =
                      nextType === 'rangeRotate' ||
                      nextType === 'rangeShake' ||
                      nextType === 'rangeMove'
                        ? initChannelRangeMotion(
                            nextType,
                            normalizedRange.min,
                            normalizedRange.max
                          )
                        : (initFixtureChannel(nextType) as LeafFixtureChannel)
                    updateRange(
                      rangeIndex,
                      {
                        ...normalizedRange,
                        channel: applyAbsoluteRangeBounds(
                          nextLeaf,
                          normalizedRange.min,
                          normalizedRange.max
                        ),
                      },
                      normalizedRange.min
                    )
                  }}
                />
              </Row>
              {renderLeafFields(
                normalizedRange.channel,
                (nextLeafChannel) =>
                  updateRange(rangeIndex, {
                    ...normalizedRange,
                    channel: nextLeafChannel,
                  }),
                {
                  compact: true,
                  onPreviewDmxValue: publishPreviewDmx,
                  valueBand: {
                    min: normalizedRange.min,
                    max: normalizedRange.max,
                  },
                }
              )}
            </RangeCard>
          )
        })}
        <Row>
          <IconButton
            size="small"
            title="Add split range (DMX band → sub-type)"
            onClick={() => {
              const rangeCount = ch.ranges.length
              const previousMax =
                rangeCount > 0 ? Math.max(...ch.ranges.map((range) => range.max)) : -1
              const nextMin = Math.min(DMX_MAX_VALUE, previousMax + 1)
              const nextRange = initSplitChannelRange(
                nextMin,
                DMX_MAX_VALUE,
                initFixtureChannel('custom') as LeafFixtureChannel,
                `Range ${rangeCount + 1}`
              )
              updateChannel({
                ...ch,
                ranges: [...ch.ranges, nextRange],
              })
            }}
          >
            <AddIcon />
          </IconButton>
          <InfoText>Add Range</InfoText>
        </Row>
      </>
    )
  }

  return renderLeafFields(ch, (nextChannel) => updateChannel(nextChannel), {
    compact: false,
  })
}

const ChannelPopupControl = styled.div`
  flex: 1 1 10rem;
  min-width: 0;
  max-width: 100%;
`

const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
  min-width: 0;
`

const InlineRow = styled.div`
  display: flex;
  align-items: center;
`

const Content = styled.div`
  & > * {
    margin-bottom: 1rem;
  }
`

const Sp2 = styled.div`
  width: 1rem;
`

const Info = styled.div`
  font-size: 0.9rem;
  margin-right: 0.5rem;
`

const InfoText = styled.div`
  font-size: 0.8rem;
  color: ${(props) => props.theme.colors.text.secondary};
`

const SectionTitle = styled.div`
  font-size: 0.85rem;
  color: ${(props) => props.theme.colors.text.secondary};
  text-transform: uppercase;
  letter-spacing: 0.05em;
`

const RangeCard = styled.div`
  border: 1px solid ${(props) => props.theme.colors.bg.lighter};
  border-radius: 0.35rem;
  padding: 0.6rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
`

const RangeHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`

const RangeTitle = styled.div`
  cursor: pointer;
  font-size: 0.85rem;
  color: ${(props) => props.theme.colors.text.secondary};
`
