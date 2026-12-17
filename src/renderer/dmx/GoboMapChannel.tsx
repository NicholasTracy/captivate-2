import { useEffect, useRef, useState } from 'react'
import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import { IconButton } from '@mui/material'
import Add from '@mui/icons-material/Add'
import Remove from '@mui/icons-material/Remove'
import NumberField from 'renderer/base/NumberField'
import Input from 'renderer/base/Input'
import { ChannelGoboMap, DMX_MAX_VALUE, DMX_MIN_VALUE } from '../../shared/dmxFixtures'
import wrapClick from 'renderer/base/wrapClick'
import { useDmxSelector, useTypedSelector } from '../redux/store'
import {
  clearGoboMapCalibrationOverride,
  setGoboMapCalibrationOverride,
} from '../redux/guiSlice'
import { getGoboMapPreviewDmxValue } from '../../shared/fixtureMapCalibration'

interface Props {
  ch: ChannelGoboMap
  fixtureID: string
  channelIndex: number
  onChange: (newChannel: ChannelGoboMap) => void
  /**
   * When false (e.g. gobo map inside a split range), skip the global calibration
   * override so multiple leaf editors cannot fight over one gui override slot.
   */
  enableCalibrationOverride?: boolean
  /** Live DMX value for the active gobo slot (used by split-range parent preview). */
  onPreviewDmxValue?: (dmxValue: number) => void
  /** Absolute DMX band when nested in a split range (slot maxes are absolute in-band). */
  valueBand?: { min: number; max: number }
}

export default function GoboMapChannel({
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
    ? Math.max(0, Math.min(Math.round(ch.defaultIndex), Math.max(0, ch.gobos.length - 1)))
    : 0
  const [activeIndex, setActiveIndex] = useState(initialIndex)

  const hasAssignedFixture = useDmxSelector((dmx) =>
    dmx.universe.some((fixture) => fixture.type === fixtureID)
  )
  const currentOverride = useTypedSelector(
    (state) => state.gui.goboMapCalibrationOverride
  )
  // Keep override out of the effect dep list — putting it there re-fires on every
  // set and can exceed React's max update depth when values fail to stabilize.
  const currentOverrideRef = useRef(currentOverride)
  currentOverrideRef.current = currentOverride

  const safeDefaultIndex = Math.max(
    0,
    Math.min(
      Number.isFinite(ch.defaultIndex) ? Math.round(ch.defaultIndex) : 0,
      Math.max(0, ch.gobos.length - 1)
    )
  )
  const safeActiveIndex = Math.max(
    0,
    Math.min(
      Number.isFinite(activeIndex) ? activeIndex : 0,
      Math.max(0, ch.gobos.length - 1)
    )
  )

  function updateGobo(
    index: number,
    updater: (gobo: ChannelGoboMap['gobos'][number]) => ChannelGoboMap['gobos'][number]
  ) {
    setActiveIndex(index)
    const nextGobos = ch.gobos.map((gobo, goboIndex) =>
      goboIndex === index ? updater(gobo) : gobo
    )

    onChange({
      ...ch,
      gobos: nextGobos,
      defaultIndex: Math.max(0, Math.min(ch.defaultIndex, nextGobos.length - 1)),
    })
  }

  function setDefaultIndex(index: number) {
    const clamped = Math.max(0, Math.min(index, ch.gobos.length - 1))
    setActiveIndex(clamped)
    onChange({
      ...ch,
      defaultIndex: clamped,
    })
  }

  function addGobo() {
    const previousMax =
      ch.gobos.length > 0
        ? Math.max(...ch.gobos.map((gobo) => gobo.max))
        : bandMin - 1
    const nextMax = Math.min(bandMax, Math.max(bandMin, previousMax + 1))
    const nextGobos = ch.gobos.concat({
      name: `Gobo ${ch.gobos.length + 1}`,
      max: nextMax,
    })

    onChange({
      ...ch,
      gobos: nextGobos,
      defaultIndex: safeDefaultIndex,
    })
  }

  function removeActiveGobo() {
    if (ch.gobos.length <= 1) return

    const removeIndex = Math.max(0, Math.min(activeIndex, ch.gobos.length - 1))
    const nextGobos = ch.gobos.filter((_, index) => index !== removeIndex)
    const nextDefaultIndex = Math.max(0, Math.min(safeDefaultIndex, nextGobos.length - 1))

    setActiveIndex(Math.max(0, Math.min(removeIndex, nextGobos.length - 1)))
    onChange({
      ...ch,
      gobos: nextGobos,
      defaultIndex: nextDefaultIndex,
    })
  }

  useEffect(() => {
    if (!Number.isFinite(activeIndex) || activeIndex < 0) {
      setActiveIndex(0)
      return
    }
    if (ch.gobos.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0)
      return
    }
    if (activeIndex < ch.gobos.length) return
    setActiveIndex(Math.max(0, ch.gobos.length - 1))
  }, [activeIndex, ch.gobos.length])

  const onPreviewDmxValueRef = useRef(onPreviewDmxValue)
  onPreviewDmxValueRef.current = onPreviewDmxValue

  const useAbsoluteSlotValues = valueBand !== undefined

  useEffect(() => {
    if (ch.gobos.length === 0) return
    const dmxValue = getGoboMapPreviewDmxValue(
      ch.gobos,
      safeActiveIndex,
      bandMin,
      useAbsoluteSlotValues
        ? { absoluteSlotValues: true, bandMax }
        : undefined
    )
    onPreviewDmxValueRef.current?.(dmxValue)
  }, [bandMax, bandMin, ch.gobos, safeActiveIndex, useAbsoluteSlotValues])

  useEffect(() => {
    if (!enableCalibrationOverride) {
      return
    }

    if (!hasAssignedFixture || ch.gobos.length === 0) {
      if (currentOverrideRef.current !== null) {
        dispatch(clearGoboMapCalibrationOverride())
      }
      return
    }

    const dmxValue = getGoboMapPreviewDmxValue(
      ch.gobos,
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
      setGoboMapCalibrationOverride({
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
    ch.gobos,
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
      dispatch(clearGoboMapCalibrationOverride())
    }
  }, [dispatch, enableCalibrationOverride])

  return (
    <Root>
      <HeaderRow>
        <Info style={{ flex: '1 0 8rem' }}>Gobo</Info>
        <Info>{valueBand ? 'Absolute DMX' : 'DMX Max'}</Info>
      </HeaderRow>

      {ch.gobos.map((gobo, index) => {
        const isDefault = safeDefaultIndex === index
        const isEditing = safeActiveIndex === index
        return (
          <GoboRow key={index}>
            <DefaultDot
              isDefault={isDefault}
              onClick={wrapClick(() => setDefaultIndex(index))}
              title={isDefault ? 'Default gobo' : 'Set as default gobo'}
            />
            <PreviewDot
              isActive={isEditing}
              onClick={wrapClick(() => setActiveIndex(index))}
              title="Preview this gobo on patched fixtures"
            />
            <NameCell title="Gobo name">
              <Input
                value={gobo.name}
                onChange={(name) => updateGobo(index, (item) => ({ ...item, name }))}
              />
            </NameCell>
            <NumberField
              val={gobo.max}
              label=""
              min={bandMin}
              max={bandMax}
              onFocus={() => setActiveIndex(index)}
              onMouseDown={() => {
                setActiveIndex(index)
                onPreviewDmxValue?.(
                  getGoboMapPreviewDmxValue(
                    ch.gobos,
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
                  getGoboMapPreviewDmxValue(
                    ch.gobos,
                    index,
                    bandMin,
                    useAbsoluteSlotValues
                      ? { absoluteSlotValues: true, bandMax }
                      : undefined
                  )
                )
              }}
              onChange={(max) => {
                updateGobo(index, (item) => ({ ...item, max }))
                onPreviewDmxValue?.(
                  getGoboMapPreviewDmxValue(
                    ch.gobos.map((item, itemIndex) =>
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
          </GoboRow>
        )
      })}

      <ButtonRow>
        <IconButton onClick={addGobo} title="Add gobo entry">
          <Add />
        </IconButton>
        <IconButton
          onClick={removeActiveGobo}
          disabled={ch.gobos.length <= 1}
          title="Remove selected gobo entry"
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

const GoboRow = styled.div`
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
