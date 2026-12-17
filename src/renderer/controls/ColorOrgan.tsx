import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import { useRealtimeSelector } from 'renderer/redux/realtimeStore'
import {
  useActiveLightScene,
  useBaseParam,
  useTypedSelector,
} from '../redux/store'
import { setColorOrgan } from '../redux/controlSlice'
import Slider from '../base/Slider'
import Select from '../base/Select'
import ParamSlider from './ParamSlider'
import {
  COLOR_ORGAN_MAX_BANDS,
  COLOR_ORGAN_MIN_BANDS,
  DEFAULT_COLOR_ORGAN_COLORS,
  colorOrganFixtureLayoutLabel,
  colorOrganFixtureLayoutUsesZ,
  colorOrganFixtureLayoutsForDepth,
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
import { SPLIT_CONTROL_NESTED_MARGIN_RIGHT } from './splitControlSpacing'

interface Props {
  splitIndex: number
}

function layoutTitle(layout: ColorOrganFixtureLayout): string {
  switch (layout) {
    case 'right-to-left':
      return 'Flip across this fixture bank so the spectrum runs right to left'
    case 'center-out':
      return '50/50 split across this fixture bank: spectrum from the middle outward on both sides'
    case 'front-to-back':
      return 'Spread the spectrum front to back across this fixture bank (Z depth)'
    case 'back-to-front':
      return 'Flip across depth so the spectrum runs back to front (Z depth)'
    case 'left-to-right':
    default:
      return 'Spread the spectrum left to right across this fixture bank'
  }
}

export default function ColorOrgan({ splitIndex }: Props) {
  const colorOrgan = useActiveLightScene(
    (scene) => scene.splitScenes[splitIndex]?.colorOrgan
  )
  const dispatch = useDispatch()
  const mix = useBaseParam('colorOrgan', splitIndex)
  const zDepthEnabled = useTypedSelector((s) => s.gui.fxtrDepthOn === true)
  const bands = useRealtimeSelector(
    (rtState) => rtState.splitStates[splitIndex]?.colorOrgan?.bands ?? []
  )
  const offset = useRealtimeSelector(
    (rtState) => rtState.splitStates[splitIndex]?.colorOrgan?.offset ?? 0
  )

  const options = normalizeColorOrganOptions(colorOrgan)
  const layoutItems = colorOrganFixtureLayoutsForDepth(zDepthEnabled)

  // If Z depth is turned off while a Z map is selected, fall back to L→R.
  useEffect(() => {
    if (
      !zDepthEnabled &&
      colorOrganFixtureLayoutUsesZ(options.fixtureLayout)
    ) {
      dispatch(
        setColorOrgan({
          splitIndex,
          patch: { fixtureLayout: 'left-to-right' },
        })
      )
    }
  }, [dispatch, options.fixtureLayout, splitIndex, zDepthEnabled])

  if (mix === undefined) {
    return null
  }

  const writeColors = (colors: string[]) => {
    dispatch(setColorOrgan({ splitIndex, patch: { colors } }))
  }

  return (
    <>
      <Root data-color-organ="module">
        <Title>Color Organ</Title>
        <BandTrack data-color-organ="bands" data-offset={offset.toFixed(4)}>
          {options.colors.map((color, index) => {
            const live = bands[index]
            const hue = live?.hue ?? 0
            const saturation = live?.saturation ?? 1
            const brightness = live?.brightness ?? 0
            const position =
              live?.position ?? (index + 0.5) / options.colors.length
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
                  background: `rgb(${Math.round(rgb.red * 255)}, ${Math.round(
                    rgb.green * 255
                  )}, ${Math.round(rgb.blue * 255)})`,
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
          <EnvelopeSliderSlot title="Decay — how long color peaks hang after the signal drops">
            <Slider
              value={options.decay}
              orientation="horizontal"
              onChange={(newVal) =>
                dispatch(
                  setColorOrgan({
                    splitIndex,
                    patch: { decay: newVal },
                  })
                )
              }
            />
          </EnvelopeSliderSlot>
          <EnvelopeNumberSlot>
            <LayoutSelectWrap
              title={layoutTitle(options.fixtureLayout)}
              data-color-organ="fixture-layout"
              data-active-layout={options.fixtureLayout}
            >
              <Select
                label="Fixture Map"
                val={
                  layoutItems.includes(options.fixtureLayout)
                    ? options.fixtureLayout
                    : 'left-to-right'
                }
                items={layoutItems}
                labelForItem={colorOrganFixtureLayoutLabel}
                onChange={(fixtureLayout) =>
                  dispatch(
                    setColorOrgan({
                      splitIndex,
                      patch: { fixtureLayout },
                    })
                  )
                }
                sx={{
                  fontSize: '0.62rem',
                  '& .MuiSelect-select': {
                    paddingTop: '0.2rem',
                    paddingBottom: '0.2rem',
                    paddingRight: '1.4rem !important',
                  },
                }}
              />
            </LayoutSelectWrap>
          </EnvelopeNumberSlot>
        </EnvelopeModuleRow>
      </Root>
      <ParamSlider
        param={'colorOrgan'}
        splitIndex={splitIndex}
        label="Color Organ"
      />
    </>
  )
}

const Root = styled(EnvelopeModuleRoot)`
  height: 180px;
  /* Nested organ level slider follows; it carries peer spacing to the next block. */
  margin-right: ${SPLIT_CONTROL_NESTED_MARGIN_RIGHT};
  overflow: hidden;
`

const Title = styled.div`
  width: ${ENVELOPE_MODULE_WIDTH_PX - 2}px;
  box-sizing: border-box;
  padding: 0.12rem 0.35rem 0;
  font-size: 0.68rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: ${(props) => props.theme.colors.text.secondary};
  flex: 0 0 auto;
`

const BandTrack = styled.div`
  position: relative;
  flex: 1 1 auto;
  min-height: 48px;
  margin: 0.12rem 0.3rem 0.1rem;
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
  padding: 0 0.3rem 0.15rem;
  box-sizing: border-box;
  flex: 0 0 auto;
`

const Swatch = styled.input`
  flex: 1 1 0;
  min-width: 0;
  height: 16px;
  padding: 0;
  border: 1px solid ${(props) => props.theme.colors.divider};
  background: transparent;
  cursor: pointer;
`

const LayoutSelectWrap = styled.div`
  display: flex;
  align-items: center;
  min-width: 6.4rem;
  max-width: 7.2rem;
  height: 100%;

  & .MuiInputBase-root {
    height: 100%;
  }
`
