import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import { DMX_MAX_VALUE, DMX_MIN_VALUE } from '../../shared/dmxFixtures'
import NumberField from '../base/NumberField'
import {
  addColorMapColor,
  setColorMapColor,
  removeColorMapColor,
} from '../redux/dmxSlice'
import { IconButton } from '@mui/material'
import Add from '@mui/icons-material/Add'
import Remove from '@mui/icons-material/Remove'
import HSpad, { ColorChannelProps } from 'renderer/base/HSpad'
import { ChannelColorMap } from '../../shared/dmxFixtures'
import { useEffect, useRef, useState } from 'react'
import wrapClick from 'renderer/base/wrapClick'
import ColorPicker from 'renderer/base/ColorPicker'
import { getColorPreview, inferColorKind } from '../../shared/dmxColors'
import { useDmxSelector, useTypedSelector } from '../redux/store'
import {
  clearColorMapCalibrationOverride,
  setColorMapCalibrationOverride,
} from '../redux/guiSlice'
import { getColorMapSlotPreviewDmxValue } from '../../shared/fixtureMapCalibration'

interface Props {
  ch: ChannelColorMap
  fixtureID: string
  channelIndex: number
  /** When set (e.g. color map inside a split range), edits flow through this instead of Redux. */
  onChange?: (newChannel: ChannelColorMap) => void
  /** When false, skip the global calibration override (avoids split-leaf fights / update loops). */
  enableCalibrationOverride?: boolean
  /** Live DMX value for the active color slot (used by split-range parent preview). */
  onPreviewDmxValue?: (dmxValue: number) => void
  /** Absolute DMX band when nested in a split range (slot maxes are absolute in-band). */
  valueBand?: { min: number; max: number }
}

export default function ColorMapChannel({
  ch,
  fixtureID,
  channelIndex,
  onChange,
  enableCalibrationOverride = true,
  onPreviewDmxValue,
  valueBand,
}: Props) {
  const bandMin = valueBand?.min ?? DMX_MIN_VALUE
  const bandMax = valueBand?.max ?? DMX_MAX_VALUE
  const dispatch = useDispatch()
  const [activeColorIndex, setActiveColorIndex] = useState(0)
  const controlled = onChange !== undefined

  const hasAssignedFixture = useDmxSelector((dmx) =>
    dmx.universe.some((fixture) => fixture.type === fixtureID)
  )
  const currentOverride = useTypedSelector(
    (state) => state.gui.colorMapCalibrationOverride
  )
  const currentOverrideRef = useRef(currentOverride)
  currentOverrideRef.current = currentOverride
  const onPreviewDmxValueRef = useRef(onPreviewDmxValue)
  onPreviewDmxValueRef.current = onPreviewDmxValue

  function replaceColors(nextColors: ChannelColorMap['colors']) {
    onChange?.({
      ...ch,
      colors: nextColors,
    })
  }

  function updateColorAt(colorIndex: number, newColor: ChannelColorMap['colors'][number]) {
    setActiveColorIndex(colorIndex)
    if (controlled) {
      replaceColors(
        ch.colors.map((color, index) =>
          index === colorIndex ? newColor : color
        )
      )
      return
    }
    dispatch(
      setColorMapColor({
        fixtureTypeId: fixtureID,
        channelIndex,
        colorIndex,
        newColor,
      })
    )
  }

  useEffect(() => {
    if (activeColorIndex < ch.colors.length) return
    setActiveColorIndex(Math.max(0, ch.colors.length - 1))
  }, [activeColorIndex, ch.colors.length])

  const useAbsoluteSlotValues = valueBand !== undefined

  useEffect(() => {
    if (ch.colors.length === 0) return
    const clampedColorIndex = Math.max(
      0,
      Math.min(activeColorIndex, ch.colors.length - 1)
    )
    onPreviewDmxValueRef.current?.(
      getColorMapSlotPreviewDmxValue(
        ch.colors,
        clampedColorIndex,
        bandMin,
        useAbsoluteSlotValues
          ? { absoluteSlotValues: true, bandMax }
          : undefined
      )
    )
  }, [activeColorIndex, bandMax, bandMin, ch.colors, useAbsoluteSlotValues])

  useEffect(() => {
    if (!enableCalibrationOverride) {
      return
    }

    if (!hasAssignedFixture || ch.colors.length === 0) {
      if (currentOverrideRef.current !== null) {
        dispatch(clearColorMapCalibrationOverride())
      }
      return
    }

    const clampedColorIndex = Math.max(
      0,
      Math.min(activeColorIndex, ch.colors.length - 1)
    )
    const dmxValue = getColorMapSlotPreviewDmxValue(
      ch.colors,
      clampedColorIndex,
      bandMin,
      useAbsoluteSlotValues
        ? { absoluteSlotValues: true, bandMax }
        : undefined
    )
    const existing = currentOverrideRef.current

    if (
      existing?.fixtureTypeId === fixtureID &&
      existing.channelIndex === channelIndex &&
      existing.dmxValue === dmxValue
    ) {
      return
    }

    dispatch(
      setColorMapCalibrationOverride({
        fixtureTypeId: fixtureID,
        channelIndex,
        dmxValue,
      })
    )
  }, [
    bandMax,
    bandMin,
    dispatch,
    enableCalibrationOverride,
    hasAssignedFixture,
    ch.colors,
    activeColorIndex,
    fixtureID,
    channelIndex,
    useAbsoluteSlotValues,
  ])

  useEffect(() => {
    if (!enableCalibrationOverride) {
      return
    }
    return () => {
      dispatch(clearColorMapCalibrationOverride())
    }
  }, [dispatch, enableCalibrationOverride])

  const safeColorIndex = Math.max(0, Math.min(activeColorIndex, ch.colors.length - 1))
  const activeColor = ch.colors[safeColorIndex] ?? {
    max: 0,
    hue: 0,
    saturation: 1,
    kind: 'color' as const,
  }

  const colorProps: ColorChannelProps = {
    hue: activeColor.hue,
    saturation: activeColor.saturation,
    onChange: (newHue, newSaturation) => {
      updateColorAt(safeColorIndex, {
        max: activeColor.max,
        hue: newHue,
        saturation: newSaturation,
        kind: inferColorKind({ hue: newHue, saturation: newSaturation }),
      })
    },
  }

  return (
    <div>
      <ColorPicker
        color={activeColor}
        onChange={(newColor) =>
          updateColorAt(safeColorIndex, {
            max: activeColor.max,
            hue: newColor.hue,
            saturation: newColor.saturation,
            kind: newColor.kind,
          })
        }
      />
      <div style={{ height: '0.5rem' }} />
      <HSpad {...colorProps} />
      <Sp />
      <ColorMapColor>
        <ColorMapVisualizer isActive={false} />
        <Info style={{ flex: '1 0 0' }}>
          {valueBand ? 'Absolute DMX' : 'DMX Value'}
        </Info>
      </ColorMapColor>
      {ch.colors.map((color, i) => {
        const isActive = safeColorIndex === i
        return (
          <ColorMapColor key={fixtureID + channelIndex + i}>
            <ColorMapVisualizer
              onClick={wrapClick(() => setActiveColorIndex(i))}
              style={{
                backgroundColor: getColorPreview(color),
              }}
              isActive={isActive}
            />
            <NumberField
              val={color.max}
              label=""
              min={bandMin}
              max={bandMax}
              onFocus={() => setActiveColorIndex(i)}
              onMouseDown={() => {
                setActiveColorIndex(i)
                onPreviewDmxValue?.(
                  getColorMapSlotPreviewDmxValue(
                    ch.colors,
                    i,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
              onClick={() => {
                setActiveColorIndex(i)
                onPreviewDmxValue?.(
                  getColorMapSlotPreviewDmxValue(
                    ch.colors,
                    i,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
              onChange={(newMax) => {
                updateColorAt(i, {
                  max: newMax,
                  hue: color.hue,
                  saturation: color.saturation,
                  kind: color.kind,
                })
                onPreviewDmxValue?.(
                  getColorMapSlotPreviewDmxValue(
                    ch.colors.map((entry, index) =>
                      index === i
                        ? {
                            ...entry,
                            max: newMax,
                          }
                        : entry
                    ),
                    i,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
            />
          </ColorMapColor>
        )
      })}
      <IconButton
        title="Add color map entry"
        onClick={() => {
          const lastColorMax = ch.colors[ch.colors.length - 1]?.max
          if (controlled) {
            replaceColors(
              ch.colors.concat({
                max: lastColorMax ?? 0,
                hue: 0,
                saturation: 1,
                kind: 'color',
              })
            )
            return
          }
          dispatch(
            addColorMapColor({
              fixtureTypeId: fixtureID,
              channelIndex,
            })
          )
        }}
      >
        <Add />
      </IconButton>
      {ch.colors.length > 1 && (
        <IconButton
          title="Remove last color map entry"
          onClick={() => {
            if (safeColorIndex === ch.colors.length - 1) {
              setActiveColorIndex(safeColorIndex - 1)
            }
            if (controlled) {
              replaceColors(ch.colors.slice(0, -1))
              return
            }
            dispatch(
              removeColorMapColor({
                fixtureTypeId: fixtureID,
                channelIndex,
              })
            )
          }}
        >
          <Remove />
        </IconButton>
      )}
    </div>
  )
}

const ColorMapColor = styled.div`
  display: flex;
  align-items: center;
`

const ColorMapVisualizer = styled.div<{ isActive: boolean }>`
  width: 2rem;
  height: 1.5rem;
  margin-right: 0.5rem;
  border: ${(props) => props.isActive && '1.5px solid white'};
  box-sizing: border-box;
`

const Info = styled.div`
  font-size: 0.9rem;
  margin-right: 0.5rem;
`

const Sp = styled.div`
  width: 1rem;
  height: 1rem;
`
