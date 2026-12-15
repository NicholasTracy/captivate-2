import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import { useRealtimeSelector } from 'renderer/redux/realtimeStore'
import { useActiveLightScene, useBaseParam } from '../redux/store'
import { setColorOrgan } from '../redux/controlSlice'
import Slider from '../base/Slider'
import ParamSlider from './ParamSlider'
import {
  COLOR_ORGAN_FIXTURE_LAYOUTS,
  COLOR_ORGAN_MAX_BANDS,
  COLOR_ORGAN_MIN_BANDS,
  DEFAULT_COLOR_ORGAN_COLORS,
  colorOrganFixtureLayoutLabel,
  hsvToRgb,
  normalizeColorOrganOptions,
  type ColorOrganFixtureLayout,
} from 'shared/colorOrgan'
import {
  ENVELOPE_MODULE_WIDTH_PX,
  EnvelopeModuleRoot,
  EnvelopeModuleRow,
  EnvelopeNumberSlot,
  EnvelopeSliderSlot,
} from './EnvelopeModuleLayout'
import DraggableNumber from '../base/DraggableNumber'

interface Props {
  splitIndex: number
}

export default function ColorOrgan({ splitIndex }: Props) {
  const colorOrgan = useActiveLightScene(
    (scene) => scene.splitScenes[splitIndex]?.colorOrgan
  )
  const dispatch = useDispatch()
  const mix = useBaseParam('colorOrgan', splitIndex)
  const bands = useRealtimeSelector(
    (rtState) => rtState.splitStates[splitIndex]?.colorOrgan?.bands ?? []
  )
  const offset = useRealtimeSelector(
    (rtState) => rtState.splitStates[splitIndex]?.colorOrgan?.offset ?? 0
  )

  if (mix === undefined) {
    return null
  }

  const options = normalizeColorOrganOptions(colorOrgan)

  const writeColors = (colors: string[]) => {
    dispatch(setColorOrgan({ splitIndex, patch: { colors } }))
  }

  return (
    <>
      <EnvelopeModuleRoot data-color-organ="module">
        <Title>Color Organ</Title>
        <BandTrack data-color-organ="bands" data-offset={offset.toFixed(4)}>
          {options.colors.map((color, index) => {
            const live = bands[index]
            const hue = live?.hue ?? 0
            const saturation = live?.saturation ?? 1
            const brightness = live?.brightness ?? 0
            const position = live?.position ?? (index + 0.5) / options.colors.length
            const rgb = hsvToRgb(hue, saturation, Math.max(0.18, brightness))
            return (
              <Band
                key={`${index}-${color}`}
                data-color-organ-band={index}
                data-position={position.toFixed(4)}
                data-hue={hue.toFixed(4)}
                data-brightness={brightness.toFixed(4)}
                data-color={live?.color ?? color}
                title={`Band ${index + 1}`}
                style={{
                  left: `${position * 100}%`,
                  height: `${Math.max(12, brightness * 100)}%`,
                  background: `rgb(${Math.round(rgb.red * 255)}, ${Math.round(rgb.green * 255)}, ${Math.round(rgb.blue * 255)})`,
                  opacity: 0.35 + mix * 0.65,
                }}
              />
            )
          })}
        </BandTrack>
        <SwatchRow>
          {options.colors.map((color, index) => (
            <Swatch
              key={`swatch-${index}`}
              type="color"
              value={color}
              title={`Band ${index + 1} color`}
              aria-label={`Band ${index + 1} color`}
              onChange={(event) => {
                const next = options.colors.slice()
                next[index] = event.target.value
                writeColors(next)
              }}
            />
          ))}
        </SwatchRow>
        <EnvelopeModuleRow>
          <EnvelopeSliderSlot title="Position shift — how far the spectrum moves each color band">
            <Slider
              value={options.positionShift}
              orientation="horizontal"
              onChange={(newVal) =>
                dispatch(
                  setColorOrgan({
                    splitIndex,
                    patch: { positionShift: newVal },
                  })
                )
              }
            />
          </EnvelopeSliderSlot>
          <EnvelopeNumberSlot>
            <DraggableNumber
              value={options.colors.length}
              min={COLOR_ORGAN_MIN_BANDS}
              max={COLOR_ORGAN_MAX_BANDS}
              title="Number of color bands"
              onChange={(newVal) => {
                const count = Math.max(
                  COLOR_ORGAN_MIN_BANDS,
                  Math.min(COLOR_ORGAN_MAX_BANDS, Math.round(newVal))
                )
                const next = options.colors.slice(0, count)
                while (next.length < count) {
                  next.push(
                    DEFAULT_COLOR_ORGAN_COLORS[next.length] ?? '#ffffff'
                  )
                }
                writeColors(next)
              }}
            />
          </EnvelopeNumberSlot>
        </EnvelopeModuleRow>
        <EnvelopeModuleRow>
          <EnvelopeSliderSlot title="Hue shift — how far hue travels between the selected band colors">
            <Slider
              value={options.hueShift}
              orientation="horizontal"
              onChange={(newVal) =>
                dispatch(
                  setColorOrgan({
                    splitIndex,
                    patch: { hueShift: newVal },
                  })
                )
              }
            />
          </EnvelopeSliderSlot>
        </EnvelopeModuleRow>
        <LayoutLabel data-active-layout={options.fixtureLayout}>
          Fixture Map · {colorOrganFixtureLayoutLabel(options.fixtureLayout)}
        </LayoutLabel>
        <LayoutRow
          role="radiogroup"
          aria-label="Color Organ fixture map"
          data-color-organ="fixture-layout"
          data-active-layout={options.fixtureLayout}
        >
          {COLOR_ORGAN_FIXTURE_LAYOUTS.map((layout) => {
            const selected = options.fixtureLayout === layout
            return (
              <LayoutButton
                key={layout}
                type="button"
                role="radio"
                aria-checked={selected}
                data-layout={layout}
                data-selected={selected ? 'true' : 'false'}
                title={layoutTitle(layout)}
                $selected={selected}
                onClick={() =>
                  dispatch(
                    setColorOrgan({
                      splitIndex,
                      patch: { fixtureLayout: layout },
                    })
                  )
                }
              >
                {colorOrganFixtureLayoutLabel(layout)}
              </LayoutButton>
            )
          })}
        </LayoutRow>
      </EnvelopeModuleRoot>
      <ParamSlider param={'colorOrgan'} splitIndex={splitIndex} label="Color Organ" />
    </>
  )
}

const Title = styled.div`
  width: ${ENVELOPE_MODULE_WIDTH_PX - 2}px;
  box-sizing: border-box;
  padding: 0.2rem 0.35rem 0;
  font-size: 0.68rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: ${(props) => props.theme.colors.text.secondary};
`

const BandTrack = styled.div`
  position: relative;
  height: 64px;
  margin: 0.2rem 0.3rem 0.15rem;
  background: #000;
  overflow: hidden;
`

const Band = styled.div`
  position: absolute;
  bottom: 0;
  width: 12px;
  margin-left: -6px;
  border-radius: 1px;
`

const SwatchRow = styled.div`
  display: flex;
  gap: 0.2rem;
  padding: 0 0.3rem 0.25rem;
  box-sizing: border-box;
`

const Swatch = styled.input`
  flex: 1 1 0;
  min-width: 0;
  height: 18px;
  padding: 0;
  border: 1px solid ${(props) => props.theme.colors.divider};
  background: transparent;
  cursor: pointer;
`

function layoutTitle(layout: ColorOrganFixtureLayout): string {
  switch (layout) {
    case 'right-to-left':
      return 'Flip across this fixture bank so the spectrum runs right to left'
    case 'center-out':
      return '50/50 split across this fixture bank: spectrum from the middle outward on both sides'
    case 'left-to-right':
    default:
      return 'Spread the spectrum left to right across this fixture bank'
  }
}

const LayoutLabel = styled.div`
  width: ${ENVELOPE_MODULE_WIDTH_PX - 2}px;
  box-sizing: border-box;
  padding: 0.05rem 0.35rem 0;
  font-size: 0.62rem;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: ${(props) => props.theme.colors.text.secondary};
`

const LayoutRow = styled.div`
  display: flex;
  gap: 0.2rem;
  padding: 0.15rem 0.3rem 0.35rem;
  box-sizing: border-box;
`

const LayoutButton = styled.button<{ $selected: boolean }>`
  flex: 1 1 0;
  min-width: 0;
  height: 1.55rem;
  padding: 0 0.15rem;
  border: 1px solid
    ${(props) =>
      props.$selected
        ? props.theme.colors.text.secondary
        : props.theme.colors.divider};
  border-radius: 2px;
  background: ${(props) =>
    props.$selected ? props.theme.colors.bg.primary : 'transparent'};
  color: ${(props) =>
    props.$selected
      ? props.theme.colors.text.primary
      : props.theme.colors.text.secondary};
  font-size: 0.58rem;
  line-height: 1.1;
  letter-spacing: 0.01em;
  cursor: pointer;
`
