import { useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import { IconButton } from '@mui/material'
import Add from '@mui/icons-material/Add'
import Remove from '@mui/icons-material/Remove'
import NumberField from 'renderer/base/NumberField'
import Input from 'renderer/base/Input'
import { ChannelPrismMap, DMX_MAX_VALUE, DMX_MIN_VALUE } from '../../shared/dmxFixtures'
import wrapClick from 'renderer/base/wrapClick'
import { useDmxSelector, useTypedSelector } from '../redux/store'
import {
  clearPrismMapCalibrationOverride,
  setPrismMapCalibrationOverride,
} from '../redux/guiSlice'
import { getPrismMapPreviewDmxValue } from '../../shared/fixtureMapCalibration'

interface Props {
  ch: ChannelPrismMap
  fixtureID: string
  channelIndex: number
  onChange: (newChannel: ChannelPrismMap) => void
  /** When false, skip the global calibration override (avoids split-leaf fights / update loops). */
  enableCalibrationOverride?: boolean
  /** Live DMX value for the active prism slot (used by split-range parent preview). */
  onPreviewDmxValue?: (dmxValue: number) => void
  /** Absolute DMX band when nested in a split range (slot maxes are absolute in-band). */
  valueBand?: { min: number; max: number }
}

export default function PrismMapChannel({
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
  const initialIndex = Number.isFinite(ch.defaultIndex)
    ? Math.max(0, Math.min(Math.round(ch.defaultIndex), Math.max(0, ch.prisms.length - 1)))
    : 0
  const [activeIndex, setActiveIndex] = useState(initialIndex)

  const hasAssignedFixture = useDmxSelector((dmx) =>
    dmx.universe.some((fixture) => fixture.type === fixtureID)
  )
  const currentOverride = useTypedSelector(
    (state) => state.gui.prismMapCalibrationOverride
  )
  const currentOverrideRef = useRef(currentOverride)
  currentOverrideRef.current = currentOverride
  const onPreviewDmxValueRef = useRef(onPreviewDmxValue)
  onPreviewDmxValueRef.current = onPreviewDmxValue

  const safeDefaultIndex = Math.max(
    0,
    Math.min(
      Number.isFinite(ch.defaultIndex) ? Math.round(ch.defaultIndex) : 0,
      Math.max(0, ch.prisms.length - 1)
    )
  )
  const safeActiveIndex = Math.max(
    0,
    Math.min(
      Number.isFinite(activeIndex) ? activeIndex : 0,
      Math.max(0, ch.prisms.length - 1)
    )
  )

  function updatePrism(
    index: number,
    updater: (prism: ChannelPrismMap['prisms'][number]) => ChannelPrismMap['prisms'][number]
  ) {
    setActiveIndex(index)
    const nextPrisms = ch.prisms.map((prism, prismIndex) =>
      prismIndex === index ? updater(prism) : prism
    )

    onChange({
      ...ch,
      prisms: nextPrisms,
      defaultIndex: Math.max(0, Math.min(ch.defaultIndex, nextPrisms.length - 1)),
    })
  }

  function setDefaultIndex(index: number) {
    const clamped = Math.max(0, Math.min(index, ch.prisms.length - 1))
    setActiveIndex(clamped)
    onChange({
      ...ch,
      defaultIndex: clamped,
    })
  }

  function addPrism() {
    const previousMax =
      ch.prisms.length > 0
        ? Math.max(...ch.prisms.map((prism) => prism.max))
        : bandMin - 1
    const nextMax = Math.min(bandMax, Math.max(bandMin, previousMax + 1))
    const nextPrisms = ch.prisms.concat({
      name: `Prism ${ch.prisms.length + 1}`,
      max: nextMax,
    })

    onChange({
      ...ch,
      prisms: nextPrisms,
      defaultIndex: safeDefaultIndex,
    })
  }

  function removeActivePrism() {
    if (ch.prisms.length <= 1) return

    const removeIndex = Math.max(0, Math.min(activeIndex, ch.prisms.length - 1))
    const nextPrisms = ch.prisms.filter((_, index) => index !== removeIndex)
    const nextDefaultIndex = Math.max(0, Math.min(safeDefaultIndex, nextPrisms.length - 1))

    setActiveIndex(Math.max(0, Math.min(removeIndex, nextPrisms.length - 1)))
    onChange({
      ...ch,
      prisms: nextPrisms,
      defaultIndex: nextDefaultIndex,
    })
  }

  useEffect(() => {
    if (!Number.isFinite(activeIndex) || activeIndex < 0) {
      setActiveIndex(0)
      return
    }
    if (ch.prisms.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0)
      return
    }
    if (activeIndex < ch.prisms.length) return
    setActiveIndex(Math.max(0, ch.prisms.length - 1))
  }, [activeIndex, ch.prisms.length])

  const useAbsoluteSlotValues = valueBand !== undefined

  useEffect(() => {
    if (ch.prisms.length === 0) return
    onPreviewDmxValueRef.current?.(
      getPrismMapPreviewDmxValue(
        ch.prisms,
        safeActiveIndex,
        bandMin,
        useAbsoluteSlotValues
          ? { absoluteSlotValues: true, bandMax }
          : undefined
      )
    )
  }, [bandMax, bandMin, ch.prisms, safeActiveIndex, useAbsoluteSlotValues])

  useEffect(() => {
    if (!enableCalibrationOverride) {
      return
    }

    if (!hasAssignedFixture || ch.prisms.length === 0) {
      if (currentOverrideRef.current !== null) {
        dispatch(clearPrismMapCalibrationOverride())
      }
      return
    }

    const dmxValue = getPrismMapPreviewDmxValue(
      ch.prisms,
      safeActiveIndex,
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
      setPrismMapCalibrationOverride({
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
    ch.prisms,
    safeActiveIndex,
    fixtureID,
    channelIndex,
    useAbsoluteSlotValues,
  ])

  useEffect(() => {
    if (!enableCalibrationOverride) {
      return
    }
    return () => {
      dispatch(clearPrismMapCalibrationOverride())
    }
  }, [dispatch, enableCalibrationOverride])

  return (
    <Root>
      <HeaderRow>
        <Info style={{ flex: '1 0 8rem' }}>Prism</Info>
        <Info>{valueBand ? 'Absolute DMX' : 'DMX Max'}</Info>
      </HeaderRow>

      {ch.prisms.map((prism, index) => {
        const isDefault = safeDefaultIndex === index
        const isEditing = safeActiveIndex === index
        return (
          <PrismRow key={index}>
            <DefaultDot
              isDefault={isDefault}
              onClick={wrapClick(() => setDefaultIndex(index))}
              title={isDefault ? 'Default prism' : 'Set as default prism'}
            />
            <PreviewDot
              isActive={isEditing}
              onClick={wrapClick(() => setActiveIndex(index))}
              title="Preview this prism on patched fixtures"
            />
            <NameCell title="Prism name">
              <Input
                value={prism.name}
                onChange={(name) => updatePrism(index, (item) => ({ ...item, name }))}
              />
            </NameCell>
            <NumberField
              val={prism.max}
              label=""
              min={bandMin}
              max={bandMax}
              onFocus={() => setActiveIndex(index)}
              onMouseDown={() => {
                setActiveIndex(index)
                onPreviewDmxValue?.(
                  getPrismMapPreviewDmxValue(
                    ch.prisms,
                    index,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
              onClick={() => {
                setActiveIndex(index)
                onPreviewDmxValue?.(
                  getPrismMapPreviewDmxValue(
                    ch.prisms,
                    index,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
              onChange={(max) => {
                updatePrism(index, (item) => ({ ...item, max }))
                onPreviewDmxValue?.(
                  getPrismMapPreviewDmxValue(
                    ch.prisms.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, max } : item
                    ),
                    index,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
            />
          </PrismRow>
        )
      })}

      <ButtonRow>
        <IconButton onClick={addPrism} title="Add prism entry">
          <Add />
        </IconButton>
        <IconButton
          onClick={removeActivePrism}
          disabled={ch.prisms.length <= 1}
          title="Remove selected prism entry"
        >
          <Remove />
        </IconButton>
      </ButtonRow>
    </Root>
  )
}

const Root = styled.div``

const HeaderRow = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 0.5rem;
  gap: 0.5rem;
`

const PrismRow = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 0.4rem;
  gap: 0.5rem;
`

const Info = styled.div`
  font-size: 0.9rem;
  color: ${(props) => props.theme.colors.text.secondary};
`

const DefaultDot = styled.div<{ isDefault: boolean }>`
  width: 0.9rem;
  height: 0.9rem;
  border-radius: 0.9rem;
  border: 1px solid #fff;
  background: ${(props) => (props.isDefault ? '#fff' : '#0000')};
  cursor: pointer;
`

const PreviewDot = styled.div<{ isActive: boolean }>`
  width: 0.9rem;
  height: 0.9rem;
  border-radius: 0.15rem;
  border: 1px solid #fff;
  background: ${(props) => (props.isActive ? '#8cf' : '#0000')};
  cursor: pointer;
`

const NameCell = styled.div`
  flex: 1 0 8rem;
`

const ButtonRow = styled.div`
  display: flex;
  align-items: center;
`
