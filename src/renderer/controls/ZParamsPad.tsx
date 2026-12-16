import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import styled from 'styled-components'
import { useDispatch } from 'react-redux'
import useDragMapped from '../hooks/useDragMapped'
import { incrementBaseParams, setBaseParams } from '../redux/controlSlice'
import { useBaseParam, useDmxSelector } from '../redux/store'
import { useOutputParam, useRealtimeSelector } from '../redux/realtimeStore'
import { STAGE_SNAP_GRID_FEET, snapStageAxisNormalized } from '../../shared/stage'
import { secondaryEnabled } from '../base/keyUtil'
import Cursor from '../base/Cursor'
import ParamXButton from './ParamXButton'
import { paramBundles } from './ParamAddButton'
import SplitDimensionSlider from './SplitDimensionSlider'
import ParamSlider from './ParamSlider'
import { SliderMidiOverlay } from '../base/MidiOverlay'
import { makeSetBaseParamAction } from '../redux/deviceState'
import { initParams } from '../../shared/params'
import {
  SPLIT_CONTROL_MARGIN_RIGHT,
  SPLIT_CONTROL_NESTED_GAP,
  SPLIT_CONTROL_X_INSET,
  SPLIT_CONTROL_X_SLOT,
  SPLIT_CONTROL_X_TOP,
} from './splitControlSpacing'

interface Props {
  splitIndex: number
}

type ZCenterMode = 'stage' | 'dance'

const Z_DEPTH_CENTER_PARAM = 'zCenterReference'

/** Nested beside the pad; root carries peer spacing to the next block. */
const featherSliderStyle: CSSProperties = {
  height: '180px',
  minHeight: '180px',
  marginRight: 0,
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function axisPosZ(value: number | undefined): number {
  if (value !== undefined) return clamp01(value)
  return 0
}

function axisWidthZ(value: number | undefined): number {
  if (value !== undefined) return value
  return 1
}

function zCenterModeFromValue(value: number | undefined): ZCenterMode {
  return value !== undefined && value > 0.5 ? 'dance' : 'stage'
}

function zCenterModeValue(mode: ZCenterMode): number {
  return mode === 'dance' ? 1 : 0
}

function zCenterPreset(mode: ZCenterMode): number {
  return mode === 'dance' ? 0.5 : 0
}

function ZWindow({
  z,
  depth,
  centerMode,
  feather = 0,
}: {
  z: number
  depth: number
  centerMode: ZCenterMode
  feather?: number
}) {
  const safeZ = clamp01(z)
  const safeDepth = clamp01(depth)
  const left =
    centerMode === 'dance' ? safeZ - safeDepth / 2 : safeZ
  const width =
    centerMode === 'dance' ? safeDepth : clamp01(safeZ + safeDepth) - safeZ

  const f = clamp01(feather)
  const fadeInsetPct = f * (40 + 60 * f)
  const useFeather = f > 0.001
  const maskImage = useFeather
    ? `linear-gradient(to right, transparent 0%, #000 ${fadeInsetPct}%, #000 ${
        100 - fadeInsetPct
      }%, transparent 100%)`
    : undefined

  return (
    <>
      <WindowRoot
        style={{
          left: `${left * 100}%`,
          width: `${Math.max(0, width) * 100}%`,
          border: useFeather ? '1px solid #aff5' : '1px solid #aff3',
          WebkitMaskImage: maskImage,
          maskImage,
          WebkitMaskComposite: useFeather ? 'source-in' : undefined,
          maskComposite: useFeather ? 'intersect' : undefined,
        }}
      />
      {useFeather ? (
        <WindowCoreFrame
          style={{
            left: `${left * 100}%`,
            width: `${Math.max(0, width) * 100}%`,
          }}
          aria-hidden
        >
          <WindowCoreEdge
            style={{
              left: `${fadeInsetPct}%`,
              width: `${100 - fadeInsetPct * 2}%`,
            }}
          />
        </WindowCoreFrame>
      ) : null}
    </>
  )
}

export default function ZParamsPad({ splitIndex }: Props) {
  const dispatch = useDispatch()
  const stage = useDmxSelector((state) => state.stage)
  const [centerMenuOpen, setCenterMenuOpen] = useState(false)

  const z = useBaseParam('z', splitIndex)
  const depth = useBaseParam('depth', splitIndex)
  const depthFeather = useBaseParam('depthFeather', splitIndex)
  const zCenterModeRaw = useBaseParam(Z_DEPTH_CENTER_PARAM, splitIndex)

  const outZ = useOutputParam('z', splitIndex)
  const outDepth = useOutputParam('depth', splitIndex)
  const featherOut = useRealtimeSelector((state) => {
    const modulated =
      state.splitStates[splitIndex]?.outputParams?.depthFeather
    if (modulated !== undefined) return modulated
    return depthFeather ?? 0
  })

  const isEnabled = z !== undefined && depth !== undefined
  const baseZ = axisPosZ(z)
  const outputZ = axisPosZ(outZ)
  const outputDepth = axisWidthZ(outDepth)

  const centerMode = zCenterModeFromValue(zCenterModeRaw)

  useEffect(() => {
    if (!isEnabled) return
    if (depthFeather !== undefined) return
    dispatch(
      setBaseParams({
        splitIndex,
        params: { depthFeather: initParams().depthFeather },
      })
    )
  }, [depthFeather, dispatch, isEnabled, splitIndex])

  function applyCenterMode(mode: ZCenterMode) {
    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          [Z_DEPTH_CENTER_PARAM]: zCenterModeValue(mode),
          z: zCenterPreset(mode),
        },
      })
    )
    setCenterMenuOpen(false)
  }

  const [dragContainer, onPointerDown] = useDragMapped(({ x, dx }, e) => {
    if (!isEnabled) {
      return
    }

    if (secondaryEnabled(e)) {
      dispatch(
        incrementBaseParams({
          splitIndex,
          params: {
            depth: dx / 2,
          },
        })
      )
      return
    }

    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          z: snapStageAxisNormalized(stage, 'z', x, STAGE_SNAP_GRID_FEET),
        },
      })
    )
  })

  if (!isEnabled) {
    return null
  }

  return (
    <Root>
      <ParamToolbar>
        <ParamXButton
          placement="toolbar"
          splitIndex={splitIndex}
          params={[...paramBundles.depth, Z_DEPTH_CENTER_PARAM]}
        />
      </ParamToolbar>
      <PadRow>
        <SliderMidiOverlay
          action={makeSetBaseParamAction(splitIndex, 'z')}
          style={{
            position: 'relative',
            width: '200px',
            minWidth: '200px',
            height: '100%',
            flexShrink: 0,
          }}
        >
          <PlotArea ref={dragContainer} onPointerDown={onPointerDown}>
            <CenterMarker aria-hidden />
            <ZWindow
              z={outputZ}
              depth={outputDepth}
              centerMode={centerMode}
              feather={featherOut}
            />
            <Cursor x={outputZ} y={0.5} color="#aff9" withVertical />
            <Cursor x={baseZ} y={0.5} color="#fff" withVertical />
            <CenterButton
              type="button"
              title="Show Z center presets"
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setCenterMenuOpen((open) => !open)
              }}
            >
              Center: {centerMode === 'stage' ? 'Stage' : 'Dance'}
            </CenterButton>
            {centerMenuOpen && (
              <CenterPopup
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
              >
                <CenterOption
                  type="button"
                  $active={centerMode === 'stage'}
                  onClick={() => applyCenterMode('stage')}
                >
                  Stage Center
                </CenterOption>
                <CenterOption
                  type="button"
                  $active={centerMode === 'dance'}
                  onClick={() => applyCenterMode('dance')}
                >
                  Dance Floor Center
                </CenterOption>
              </CenterPopup>
            )}
            <PadCaption>Z Depth</PadCaption>
          </PlotArea>
        </SliderMidiOverlay>

        <DepthControls
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <DepthRack>
            <SplitDimensionSlider
              param="depth"
              splitIndex={splitIndex}
              label="Depth"
              title="Depth of the Z movement window"
            />
          </DepthRack>
        </DepthControls>

        <ParamSlider
          param="depthFeather"
          splitIndex={splitIndex}
          hideRemoveButton
          label="Feather"
          wrapperStyle={featherSliderStyle}
        />
      </PadRow>
    </Root>
  )
}

const Root = styled.div`
  position: relative;
  width: max-content;
  min-width: 200px;
  height: 180px;
  margin-right: ${SPLIT_CONTROL_MARGIN_RIGHT};
  padding-right: ${SPLIT_CONTROL_X_SLOT};
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  overflow: visible;
`

const ParamToolbar = styled.div`
  position: absolute;
  top: ${SPLIT_CONTROL_X_TOP};
  right: ${SPLIT_CONTROL_X_INSET};
  left: auto;
  height: auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0;
  z-index: 20;
  pointer-events: auto;
`

const PadRow = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: ${SPLIT_CONTROL_NESTED_GAP};
`

const PlotArea = styled.div`
  position: relative;
  width: 200px;
  min-width: 200px;
  height: 100%;
  min-height: 180px;
  flex-shrink: 0;
  overflow: hidden;
  background: #000;
  border: 1px solid ${(props) => props.theme.colors.divider};
`

const WindowRoot = styled.div`
  position: absolute;
  top: 0;
  height: 100%;
  background: #aff2;
  border-radius: 0.2rem;
  box-sizing: border-box;
  pointer-events: none;
`

const WindowCoreFrame = styled.div`
  position: absolute;
  top: 0;
  height: 100%;
  pointer-events: none;
  box-sizing: border-box;
`

const WindowCoreEdge = styled.div`
  position: absolute;
  top: 8%;
  height: 84%;
  border: 1px dashed rgba(170, 255, 255, 0.55);
  border-radius: 0.12rem;
  box-sizing: border-box;
  pointer-events: none;
`

const CenterMarker = styled.div`
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.9rem;
  height: 0.9rem;
  transform: translate(-50%, -50%);
  border-radius: 999px;
  border: 1px solid #ffffff6a;
  background: radial-gradient(
    circle at center,
    #ffffff55 0 22%,
    #ffffff05 58%,
    #0000 100%
  );
  pointer-events: none;
  z-index: 0;

  &::before,
  &::after {
    content: '';
    position: absolute;
    background: #ffffff5a;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
  }

  &::before {
    width: 0.04rem;
    height: 1.1rem;
  }

  &::after {
    width: 1.1rem;
    height: 0.04rem;
  }
`

const PadCaption = styled.div`
  position: absolute;
  left: 0.3rem;
  bottom: 0.2rem;
  font-size: 0.62rem;
  color: #cfefff;
  background: #0009;
  border-radius: 0.2rem;
  padding: 0.06rem 0.28rem;
`

const CenterButton = styled.button`
  position: absolute;
  left: 0.3rem;
  top: 0.3rem;
  font-size: 0.6rem;
  color: #cfefff;
  background: #0008;
  border: 1px solid #ffffff3d;
  border-radius: 0.2rem;
  padding: 0.08rem 0.3rem;
  cursor: pointer;
`

const CenterPopup = styled.div`
  position: absolute;
  left: 0.3rem;
  top: 2rem;
  min-width: 8.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.22rem;
  background: #05070ecc;
  border: 1px solid #ffffff33;
  border-radius: 0.24rem;
  z-index: 3;
`

const CenterOption = styled.button<{ $active: boolean }>`
  background: ${(props) => (props.$active ? '#7fa8ff35' : '#0008')};
  color: ${(props) => (props.$active ? '#f3f7ff' : '#d0d8e9')};
  border: 1px solid ${(props) => (props.$active ? '#8fb1ff88' : '#ffffff22')};
  border-radius: 0.24rem;
  font-size: 0.62rem;
  padding: 0.14rem 0.24rem;
  text-align: left;
  cursor: pointer;
`

const DepthControls = styled.div`
  position: relative;
  width: 2.05rem;
  min-width: 2.05rem;
  height: 100%;
  min-height: 180px;
  align-self: stretch;
  padding: 0.1rem 0.16rem;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 0.3rem;
  background: rgba(0, 0, 0, 0.62);
  display: flex;
  align-items: stretch;
  justify-content: center;
  z-index: 1;
`

const DepthRack = styled.div`
  display: flex;
  align-items: stretch;
  justify-content: center;
  width: 100%;
  height: 100%;
`
