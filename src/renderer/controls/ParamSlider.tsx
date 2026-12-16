import { auxColorParamTrackGradient } from '../../shared/dmxColors'
import {
  DefaultParam,
  MOVER_PHASE_MAX_DEG,
  paramDisplayName,
} from '../../shared/params'
import SliderBase from '../base/SliderBase'
import { useBaseParam } from '../redux/store'
import { useDispatch } from 'react-redux'
import { deleteBaseParams, setBaseParams } from '../redux/controlSlice'
import LiveSliderCursor from './LiveSliderCursor'
import ManualSliderCursor from './ManualSliderCursor'
import { SliderMidiOverlay } from '../base/MidiOverlay'
import { makeSetBaseParamAction } from '../redux/deviceState'
import type { CSSProperties } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styled, { useTheme } from 'styled-components'
import {
  SPLIT_CONTROL_MARGIN_RIGHT,
  SPLIT_CONTROL_X_INSET,
  SPLIT_CONTROL_X_SLOT,
  SPLIT_CONTROL_X_TOP,
} from './splitControlSpacing'

interface Props {
  param: DefaultParam | string
  splitIndex: number
  hideRemoveButton?: boolean
  label?: string
  wrapperStyle?: CSSProperties
  manualCursorColor?: string
  liveCursorColor?: string
}

const DEGREE_TICK_PARAMS = new Set(['moverPhasePan', 'moverPhaseTilt'])

function phaseDegreeTicks(maxDeg: number): number[] {
  const step = 15
  const ticks: number[] = []
  for (let d = 0; d <= maxDeg + 0.001; d += step) {
    ticks.push(Math.round(d))
  }
  if (ticks[ticks.length - 1] !== maxDeg) {
    ticks.push(maxDeg)
  }
  return ticks
}

const PHASE_DEGREE_TICKS = phaseDegreeTicks(MOVER_PHASE_MAX_DEG)

export default function ParamSlider({
  param,
  splitIndex,
  hideRemoveButton = false,
  label,
  wrapperStyle,
  manualCursorColor = '#fff',
  liveCursorColor,
}: Props) {
  const radius = 0.4

  const value = useBaseParam(param, splitIndex)
  const dispatch = useDispatch()
  const onChange = (newVal: number) => {
    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          [param]: newVal,
        },
      })
    )
  }
  const onRemove = () => {
    dispatch(
      deleteBaseParams({
        splitIndex,
        params: [param],
      })
    )
  }

  const showDegreeTicks = DEGREE_TICK_PARAMS.has(param)

  if (value === undefined) return null
  const sliderLabel = label ?? paramDisplayName(param)
  const trackBackground = auxColorParamTrackGradient(param)
  const degreeTicks = showDegreeTicks ? PHASE_DEGREE_TICKS : []

  const content = (
    <>
      {!hideRemoveButton ? (
        <CornerRemoveButton
          type="button"
          title={`Remove ${sliderLabel}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRemove}
        >
          x
        </CornerRemoveButton>
      ) : null}
      {showDegreeTicks ? (
        <DegreeTickColumn aria-hidden title={sliderLabel}>
          {degreeTicks.map((deg) => {
            const t = MOVER_PHASE_MAX_DEG <= 0 ? 0 : deg / MOVER_PHASE_MAX_DEG
            return (
              <DegreeTick
                key={deg}
                style={{ bottom: `${t * 100}%` }}
                title={`${deg}°`}
              >
                {`${deg}°`}
              </DegreeTick>
            )
          })}
        </DegreeTickColumn>
      ) : (
        <VerticalSplitLabel text={sliderLabel} />
      )}
      <div
        style={{
          flex: '1 1 auto',
          minHeight: 0,
          alignSelf: 'stretch',
          paddingTop: 0,
          boxSizing: 'border-box',
        }}
      >
        <SliderBase
          orientation="vertical"
          radius={radius}
          verticalPadRem={0.1}
          trackBackground={trackBackground}
          onChange={onChange}
        >
          <LiveSliderCursor
            orientation="vertical"
            param={param}
            radius={radius}
            splitIndex={splitIndex}
            color={liveCursorColor}
          />
          <ManualSliderCursor
            orientation="vertical"
            param={param}
            splitIndex={splitIndex}
            value={value}
            radius={radius}
            color={manualCursorColor}
            border
          />
        </SliderBase>
      </div>
    </>
  )

  const defaultWrapperStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    height: '180px',
    minHeight: '180px',
    marginRight: SPLIT_CONTROL_MARGIN_RIGHT,
    position: 'relative',
    paddingLeft: showDegreeTicks ? '1.65rem' : '1.25rem',
    paddingRight: hideRemoveButton ? 0 : SPLIT_CONTROL_X_SLOT,
    boxSizing: 'border-box',
  }

  const mergedWrapperStyle: CSSProperties = {
    ...defaultWrapperStyle,
    ...wrapperStyle,
  }

  return (
    <SliderMidiOverlay
      action={makeSetBaseParamAction(splitIndex, param)}
      style={mergedWrapperStyle}
    >
      {content}
    </SliderMidiOverlay>
  )
}

const CornerRemoveButton = styled.button`
  position: absolute;
  top: ${SPLIT_CONTROL_X_TOP};
  right: ${SPLIT_CONTROL_X_INSET};
  z-index: 6;
  width: 1rem;
  height: 1rem;
  line-height: 0.86rem;
  border-radius: 999px;
  border: 1px solid ${(p) => p.theme.colors.divider};
  background: ${(p) => p.theme.colors.bg.raised};
  color: ${(p) => p.theme.colors.text.secondary};
  font-size: 0.62rem;
  cursor: pointer;
  padding: 0;
  margin: 0;
  box-shadow: ${(p) => p.theme.elevation.shadowSm};

  :hover {
    color: ${(p) => p.theme.colors.text.primary};
    border-color: ${(p) =>
      p.theme.mode === 'light' ? 'rgba(0, 0, 0, 0.4)' : '#ffffff77'};
  }
`

const DegreeTickColumn = styled.div`
  position: absolute;
  left: 0;
  top: 0.35rem;
  bottom: 0.35rem;
  width: 1.5rem;
  pointer-events: none;
`

const DegreeTick = styled.span`
  position: absolute;
  left: 0;
  transform: translateY(50%);
  font-size: 0.52rem;
  line-height: 1;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: ${(p) => p.theme.colors.text.secondary};
  white-space: nowrap;
  user-select: none;
`

function VerticalSplitLabel({ text }: { text: string }) {
  const theme = useTheme()
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const tickerRef = useRef<HTMLDivElement | null>(null)
  const [overflowPx, setOverflowPx] = useState(0)

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const ticker = tickerRef.current
    if (viewport === null || ticker === null) {
      return
    }

    const measure = () => {
      const visibleHeight = Math.max(0, viewport.clientHeight)
      const requiredLength = Math.max(0, ticker.scrollWidth)
      const nextOverflow = Math.max(0, requiredLength - visibleHeight + 4)
      setOverflowPx((current) =>
        Math.abs(current - nextOverflow) > 0.5 ? nextOverflow : current
      )
    }

    measure()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(ticker)
    return () => observer.disconnect()
  }, [text])

  useEffect(() => {
    const ticker = tickerRef.current
    if (ticker === null || overflowPx <= 1) {
      return
    }

    const durationMs = Math.max(5000, Math.round(overflowPx * 90 + 4000))
    const animation = ticker.animate(
      [
        { transform: 'translateX(0px)', offset: 0 },
        { transform: 'translateX(0px)', offset: 0.18 },
        { transform: `translateX(-${overflowPx}px)`, offset: 0.5 },
        { transform: `translateX(-${overflowPx}px)`, offset: 0.82 },
        { transform: 'translateX(0px)', offset: 1 },
      ],
      {
        duration: durationMs,
        easing: 'ease-in-out',
        iterations: Infinity,
      }
    )
    return () => animation.cancel()
  }, [overflowPx, text])

  return (
    <div
      ref={viewportRef}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: '1.05rem',
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
      title={text}
    >
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%) rotate(-90deg)',
          transformOrigin: 'center center',
        }}
      >
        <div
          ref={tickerRef}
          style={{
            whiteSpace: 'nowrap',
            fontSize: '0.66rem',
            fontWeight: 600,
            lineHeight: 1,
            letterSpacing: '0.015em',
            color: theme.colors.text.primary,
            textShadow:
              theme.mode === 'light' ? 'none' : '0 0 0.3rem rgba(0, 0, 0, 0.7)',
            willChange: overflowPx > 1 ? 'transform' : 'auto',
          }}
        >
          {text}
        </div>
      </div>
    </div>
  )
}
