import { useEffect, useMemo } from 'react'
import styled from 'styled-components'
import { useDispatch } from 'react-redux'
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong'
import FlipIcon from '@mui/icons-material/Flip'
import GroupWorkIcon from '@mui/icons-material/GroupWork'
import SwapHorizIcon from '@mui/icons-material/SwapHoriz'
import SwapVertIcon from '@mui/icons-material/SwapVert'
import useDragMapped from '../hooks/useDragMapped'
import { setBaseParams } from '../redux/controlSlice'
import XYAxisCursor from './XYAxisCursor'
import { useBaseParam, useDmxSelector, useTypedSelector, useActiveLightScene } from 'renderer/redux/store'
import { initMoverCalibration, isMoverFixtureType } from '../../shared/dmxFixtures'
import MidiOverlay_xy from '../base/MidiOverlay_xy'
import { makeSetBaseParamAction } from '../redux/deviceState'
import {
  MoverPatternHelpButton,
} from '../pages/moverHelpButtons'
import {
  MOVER_MODE_FOLLOW_SPOT,
  MOVER_MODE_MIRROR,
  MOVER_MODE_TANDEM,
  MOVER_TANDEM_MAX_SPREAD,
} from '../../shared/moverPadTargets'
import {
  applyBeamRelativeTiltLabels,
  computeMoverPadGuides,
  estimateBeamElevation01,
  estimatePanHeadingDeg,
  tiltPadRaisesBeamElevation,
  type MoverPadGuides,
} from '../../shared/moverPadGuides'
import { baseMoverGroupName } from '../../shared/moverOrdering'
import { dmxFixtureMatchesSceneGroups } from '../../shared/sceneGroups'
import { SPLIT_CONTROL_SOFT_MARGIN_RIGHT } from './splitControlSpacing'

interface Props {
  splitIndex: number
}

type MoverModeOption = 'followSpot' | 'tandem' | 'mirror'

/** Soft snap radius for guide lines (normalized 0–1). Gentle, not a hard lock. */
const XY_GUIDE_DETENT_RADIUS = 0.038

function applyGuideDetent(
  value: number,
  guides: ReadonlyArray<number>
): number {
  let best = value
  let bestDist = XY_GUIDE_DETENT_RADIUS
  for (const guide of guides) {
    const dist = Math.abs(value - guide)
    if (dist <= bestDist) {
      bestDist = dist
      best = guide
    }
  }
  return best
}

function applyAxisGuideDetents(
  x: number,
  y: number,
  guides: MoverPadGuides
): { x: number; y: number } {
  return {
    x: applyGuideDetent(
      x,
      guides.pan.map((g) => g.x)
    ),
    y: applyGuideDetent(
      y,
      guides.tilt.map((g) => g.y)
    ),
  }
}

function normalizeMoverMode(value: number): number {
  const rounded = Math.round(value)
  if (rounded < MOVER_MODE_FOLLOW_SPOT || rounded > MOVER_MODE_MIRROR) {
    return MOVER_MODE_FOLLOW_SPOT
  }
  return rounded
}

function moverModeToOption(mode: number): MoverModeOption {
  if (mode === MOVER_MODE_TANDEM) return 'tandem'
  if (mode === MOVER_MODE_MIRROR) return 'mirror'
  return 'followSpot'
}

function moverModeFromOption(option: MoverModeOption): number {
  if (option === 'tandem') return MOVER_MODE_TANDEM
  if (option === 'mirror') return MOVER_MODE_MIRROR
  return MOVER_MODE_FOLLOW_SPOT
}

function moverModeTooltip(option: MoverModeOption, kinematicsOn: boolean) {
  if (option === 'tandem') return 'Tandem'
  if (option === 'mirror') return 'Mirror'
  return kinematicsOn ? 'Follow Spot' : 'Follow'
}

function MoverModeIcon({ option }: { option: MoverModeOption }) {
  if (option === 'tandem') return <GroupWorkIcon fontSize="inherit" />
  if (option === 'mirror') return <FlipIcon fontSize="inherit" />
  return <CenterFocusStrongIcon fontSize="inherit" />
}

export default function XYAxispad({ splitIndex }: Props) {
  const dispatch = useDispatch()
  const moverAdvancedControlEnabled = useTypedSelector(
    (state) => state.gui.moverAdvancedControlEnabled
  )
  const splitGroups = useActiveLightScene(
    (scene) => scene.splitScenes[splitIndex]?.groups ?? {}
  )
  // Gate modes by this split's mover groups — not global any-group kinematics.
  const kinematicsUiEnabled = useDmxSelector((state) => {
    const settings = state.moverGroupSettings ?? {}
    const moverGroupById = state.moverGroupByFixtureId ?? {}
    return state.universe.some((fixture) => {
      const fixtureType = state.fixtureTypesByID[fixture.type]
      const isMover =
        fixtureType !== undefined && isMoverFixtureType(fixtureType)
      if (!isMover) return false
      const fixtureGroups = fixture.groups ?? []
      const inSplit = dmxFixtureMatchesSceneGroups(splitGroups, {
        fixtureGroups: fixtureGroups,
        fixtureTypeName: fixtureType?.name,
        isMover: true,
      })
      if (!inSplit) return false
      const fixtureId =
        typeof fixture.id === 'string' ? fixture.id.trim() : ''
      const groupName =
        (fixtureId.length > 0 ? moverGroupById[fixtureId]?.trim() : '') ||
        fixtureType?.name?.trim() ||
        ''
      if (groupName.length === 0) {
        return false
      }
      const base = baseMoverGroupName(groupName)
      return (
        settings[groupName]?.kinematicsEnabled === true ||
        settings[base]?.kinematicsEnabled === true
      )
    })
  })

  const modeOptions = useMemo((): MoverModeOption[] => {
    if (kinematicsUiEnabled) {
      return ['followSpot', 'tandem', 'mirror']
    }
    return ['mirror']
  }, [kinematicsUiEnabled])

  const padGuides = useDmxSelector((state) => {
    const sources: Array<{
      calibration: ReturnType<typeof initMoverCalibration>
      bounds: (typeof state.universe)[number]['moverBounds']
      mountOrientation: (typeof state.universe)[number]['moverMountOrientation']
    }> = []

    for (const fixture of state.universe) {
      const fixtureType = state.fixtureTypesByID[fixture.type]
      if (fixtureType === undefined || !isMoverFixtureType(fixtureType)) {
        continue
      }
      const inSplit = dmxFixtureMatchesSceneGroups(splitGroups, {
        fixtureGroups: fixture.groups ?? [],
        fixtureTypeName: fixtureType.name,
        isMover: true,
      })
      if (!inSplit) continue

      sources.push({
        calibration: fixtureType.moverCalibration ?? initMoverCalibration(),
        bounds: fixture.moverBounds,
        mountOrientation: fixture.moverMountOrientation,
      })
    }

    return computeMoverPadGuides(sources)
  })

  const [dragContainer, onPointerDown] = useDragMapped(({ x, y }) => {
    const next = applyAxisGuideDetents(x, y, padGuides)
    dispatch(
      setBaseParams({
        splitIndex,
        params: {
          xAxis: next.x,
          yAxis: next.y,
        },
      })
    )
  })

  const xAxis = useBaseParam('xAxis', splitIndex)
  const yAxis = useBaseParam('yAxis', splitIndex)
  const moverSpread = useBaseParam('moverSpread', splitIndex)
  const moverMirrorX = useBaseParam('moverMirrorX', splitIndex)
  const moverMirrorY = useBaseParam('moverMirrorY', splitIndex)
  const moverModeRaw = useBaseParam('moverMode', splitIndex)

  useEffect(() => {
    if (xAxis === undefined || yAxis === undefined) {
      return
    }

    const nextParams: { [key: string]: number } = {}
    if (moverSpread === undefined) nextParams.moverSpread = 0
    if (moverMirrorX === undefined) nextParams.moverMirrorX = 0
    if (moverMirrorY === undefined) nextParams.moverMirrorY = 0
    if (moverModeRaw === undefined) {
      nextParams.moverMode = kinematicsUiEnabled
        ? MOVER_MODE_FOLLOW_SPOT
        : MOVER_MODE_MIRROR
    }

    if (Object.keys(nextParams).length > 0) {
      dispatch(
        setBaseParams({
          splitIndex,
          params: nextParams,
        })
      )
    }
  }, [
    dispatch,
    kinematicsUiEnabled,
    moverMirrorX,
    moverMirrorY,
    moverModeRaw,
    moverSpread,
    splitIndex,
    xAxis,
    yAxis,
  ])

  // Coerce non-mirror modes to shared raw when kinematics off.
  useEffect(() => {
    if (!moverAdvancedControlEnabled || moverModeRaw === undefined) {
      return
    }
    if (kinematicsUiEnabled) {
      return
    }
    const mode = normalizeMoverMode(moverModeRaw)
    if (mode !== MOVER_MODE_MIRROR && mode !== MOVER_MODE_FOLLOW_SPOT) {
      dispatch(
        setBaseParams({
          splitIndex,
          params: { moverMode: MOVER_MODE_FOLLOW_SPOT },
        })
      )
    }
  }, [
    dispatch,
    kinematicsUiEnabled,
    moverAdvancedControlEnabled,
    moverModeRaw,
    splitIndex,
  ])

  if (
    xAxis === undefined ||
    yAxis === undefined ||
    moverSpread === undefined ||
    moverMirrorX === undefined ||
    moverMirrorY === undefined ||
    moverModeRaw === undefined
  ) {
    return null
  }

  const moverMode = normalizeMoverMode(moverModeRaw)
  const mirrorXEnabled = moverMirrorX > 0.5
  const mirrorYEnabled = moverMirrorY > 0.5
  const displayMode = kinematicsUiEnabled
    ? moverMode
    : moverMode === MOVER_MODE_MIRROR
      ? MOVER_MODE_MIRROR
      : MOVER_MODE_FOLLOW_SPOT

  return (
    <Root>
      <MidiOverlay_xy
        splitIndex={splitIndex}
        labels={['Pan', 'Tilt']}
        style={{
          width: '200px',
          minWidth: '200px',
          height: '100%',
          flexShrink: 0,
          alignSelf: 'stretch',
        }}
        actions={[
          makeSetBaseParamAction(splitIndex, 'xAxis'),
          makeSetBaseParamAction(splitIndex, 'yAxis'),
        ]}
      >
        <PadSurface ref={dragContainer} onPointerDown={onPointerDown}>
          <AxisGuideOverlay
            guides={padGuides}
            panX={xAxis ?? 0.5}
            tiltY={yAxis ?? 0.5}
            aria-hidden
          />
          <XYAxisCursor splitIndex={splitIndex} />
        </PadSurface>
      </MidiOverlay_xy>

      <MoverControls
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {moverAdvancedControlEnabled ? (
          <>
        <ControlLabelRow>
          <ControlLabel>Pattern</ControlLabel>
          <MoverPatternHelpButton />
        </ControlLabelRow>
        {kinematicsUiEnabled ? (
          <SelectRow>
            <ModeIconRow>
              {modeOptions.map((option) => {
                const active = moverModeToOption(moverMode) === option
                return (
                  <IconToggle
                    key={option}
                    type="button"
                    $active={active}
                    title={moverModeTooltip(option, kinematicsUiEnabled)}
                    aria-label={moverModeTooltip(option, kinematicsUiEnabled)}
                    aria-pressed={active}
                    onClick={() => {
                      const nextMode = moverModeFromOption(option)
                      const nextParams: { [key: string]: number } = {
                        moverMode: nextMode,
                      }
                      if (
                        nextMode === MOVER_MODE_MIRROR &&
                        !mirrorXEnabled &&
                        !mirrorYEnabled
                      ) {
                        nextParams.moverMirrorX = 1
                        nextParams.moverMirrorY = 0
                      }
                      dispatch(
                        setBaseParams({
                          splitIndex,
                          params: nextParams,
                        })
                      )
                    }}
                  >
                    <MoverModeIcon option={option} />
                  </IconToggle>
                )
              })}
            </ModeIconRow>
          </SelectRow>
        ) : (
          <SelectRow>
            <ModeIconRow>
              <IconToggle
                type="button"
                $active={moverMode === MOVER_MODE_MIRROR}
                title="Mirror"
                aria-label="Mirror"
                aria-pressed={moverMode === MOVER_MODE_MIRROR}
                onClick={() => {
                  const nextOn = moverMode !== MOVER_MODE_MIRROR
                  dispatch(
                    setBaseParams({
                      splitIndex,
                      params: {
                        moverMode: nextOn
                          ? MOVER_MODE_MIRROR
                          : MOVER_MODE_FOLLOW_SPOT,
                        ...(nextOn && !mirrorXEnabled && !mirrorYEnabled
                          ? { moverMirrorX: 1, moverMirrorY: 0 }
                          : {}),
                      },
                    })
                  )
                }}
              >
                <FlipIcon fontSize="inherit" />
              </IconToggle>
            </ModeIconRow>
          </SelectRow>
        )}

        {kinematicsUiEnabled && displayMode === MOVER_MODE_TANDEM && (
          <SpreadInput
            type="range"
            title="Tandem distance"
            aria-label="Tandem distance"
            min={0}
            max={MOVER_TANDEM_MAX_SPREAD}
            step={0.01}
            value={moverSpread}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onChange={(event) => {
              dispatch(
                setBaseParams({
                  splitIndex,
                  params: {
                    moverSpread: Math.max(
                      0,
                      Math.min(
                        MOVER_TANDEM_MAX_SPREAD,
                        Number(event.target.value) || 0
                      )
                    ),
                  },
                })
              )
            }}
          />
        )}

        {(displayMode === MOVER_MODE_MIRROR ||
          (!kinematicsUiEnabled && moverMode === MOVER_MODE_MIRROR)) && (
          <ModeIconRow>
            <IconToggle
              type="button"
              $active={mirrorXEnabled}
              title="Mirror left/right"
              aria-label="Mirror left/right"
              aria-pressed={mirrorXEnabled}
              onClick={() => {
                const nextX = mirrorXEnabled ? 0 : 1
                const safeNextX = nextX === 0 && !mirrorYEnabled ? 1 : nextX
                dispatch(
                  setBaseParams({
                    splitIndex,
                    params: {
                      moverMirrorX: safeNextX,
                    },
                  })
                )
              }}
            >
              <SwapHorizIcon fontSize="inherit" />
            </IconToggle>
            <IconToggle
              type="button"
              $active={mirrorYEnabled}
              title="Mirror top/bottom"
              aria-label="Mirror top/bottom"
              aria-pressed={mirrorYEnabled}
              onClick={() => {
                const nextY = mirrorYEnabled ? 0 : 1
                const safeNextY = nextY === 0 && !mirrorXEnabled ? 1 : nextY
                dispatch(
                  setBaseParams({
                    splitIndex,
                    params: {
                      moverMirrorY: safeNextY,
                    },
                  })
                )
              }}
            >
              <SwapVertIcon fontSize="inherit" />
            </IconToggle>
          </ModeIconRow>
        )}
          </>
        ) : null}
      </MoverControls>
    </Root>
  )
}

const Root = styled.div`
  display: flex;
  align-items: stretch;
  gap: 0.5rem;
  margin-right: ${SPLIT_CONTROL_SOFT_MARGIN_RIGHT};
  min-width: max-content;
  height: 180px;
  min-height: 180px;
  max-height: 180px;
  box-sizing: border-box;
`

const PadSurface = styled.div`
  position: relative;
  width: 200px;
  min-width: 200px;
  height: 100%;
  box-sizing: border-box;
  background: #000;
  overflow: hidden;
  border: 1px solid ${(props) => props.theme.colors.divider};
`

/** Crossing bounds + midpoints of each open segment, longest first. */
function segmentMidpoints(
  crossings: ReadonlyArray<number>,
  lo = 0,
  hi = 1
): number[] {
  const pts = [
    lo,
    hi,
    ...crossings.filter(
      (c) => Number.isFinite(c) && c > lo + 1e-6 && c < hi - 1e-6
    ),
  ]
    .sort((a, b) => a - b)
    .filter((v, i, arr) => i === 0 || Math.abs(v - arr[i - 1]) > 1e-5)

  if (pts.length < 2) {
    return [(lo + hi) * 0.5]
  }

  const mids: Array<{ mid: number; len: number }> = []
  for (let i = 0; i < pts.length - 1; i++) {
    mids.push({
      mid: (pts[i] + pts[i + 1]) * 0.5,
      len: pts[i + 1] - pts[i],
    })
  }
  mids.sort((a, b) => b.len - a.len)
  return mids.map((m) => m.mid)
}

type OnLineLabel = {
  key: string
  text: string
  x: number
  y: number
  /** CSS degrees; 0 = horizontal along tilt, -90 = vertical along pan. */
  angleDeg: number
  wrap: boolean
}

/** Approx label AABB in pad-normalized space (pad ~200×180). */
function labelAabb(label: OnLineLabel): {
  x0: number
  y0: number
  x1: number
  y1: number
} {
  const vertical = Math.abs(label.angleDeg) > 45
  // "CENTER" ~0.16 wide × 0.055 tall when horizontal; swapped when rotated.
  const halfW = vertical ? 0.038 : 0.095
  const halfH = vertical ? 0.095 : 0.038
  return {
    x0: label.x - halfW,
    y0: label.y - halfH,
    x1: label.x + halfW,
    y1: label.y + halfH,
  }
}

function aabbsOverlap(
  a: { x0: number; y0: number; x1: number; y1: number },
  b: { x0: number; y0: number; x1: number; y1: number },
  pad = 0.012
): boolean {
  return !(
    a.x1 + pad < b.x0 ||
    b.x1 + pad < a.x0 ||
    a.y1 + pad < b.y0 ||
    b.y1 + pad < a.y0
  )
}

function clampPad(value: number): number {
  return Math.min(0.92, Math.max(0.08, value))
}

/**
 * Prefer mid-gap on the line; if that collides, try other gaps, then nudge
 * along the line, then a slight perpendicular off-line shift.
 */
function placeLabelAvoidingCollisions(
  seed: OnLineLabel,
  alongMids: ReadonlyArray<number>,
  placed: ReadonlyArray<OnLineLabel>,
  axis: 'pan' | 'tilt'
): OnLineLabel {
  const alongNudge = [0, 0.05, -0.05, 0.1, -0.1, 0.15, -0.15, 0.22, -0.22]
  const offNudge = [0, 0.028, -0.028, 0.045, -0.045]

  const candidates: OnLineLabel[] = []
  for (const mid of alongMids) {
    for (const along of alongNudge) {
      for (const off of offNudge) {
        if (axis === 'pan') {
          candidates.push({
            ...seed,
            x: clampPad(seed.x + off),
            y: clampPad(mid + along),
          })
        } else {
          candidates.push({
            ...seed,
            x: clampPad(mid + along),
            y: clampPad(seed.y + off),
          })
        }
      }
    }
  }

  for (const candidate of candidates) {
    const box = labelAabb(candidate)
    const hits = placed.some((other) => aabbsOverlap(box, labelAabb(other)))
    if (!hits) {
      return candidate
    }
  }

  // Last resort: keep preferred mid-gap even if slightly overlapping.
  if (axis === 'pan') {
    return { ...seed, y: clampPad(alongMids[0] ?? 0.5) }
  }
  return { ...seed, x: clampPad(alongMids[0] ?? 0.5) }
}

function buildOnLineLabels(guides: MoverPadGuides): OnLineLabel[] {
  // Sparse Cartesian chrome: Center + Mid / Floor / Ceiling only.
  // Pan L/R/Rear live on the beam-relative polar ring instead.
  const drawnPan = guides.pan.filter(
    (g) => g.primary && g.label === 'Center'
  )
  const drawnTilt = guides.tilt.filter((g) => g.primary)
  const panXs = drawnPan.map((g) => g.x)
  const tiltYs = drawnTilt.map((g) => g.y)
  const panGapMids = segmentMidpoints(tiltYs)
  const tiltGapMids = segmentMidpoints(panXs.length > 0 ? panXs : [0.5])

  const placed: OnLineLabel[] = []

  drawnPan.forEach((g, index) => {
    const rotatedMids =
      panGapMids.length === 0
        ? [0.5]
        : [
            ...panGapMids.slice(index % panGapMids.length),
            ...panGapMids.slice(0, index % panGapMids.length),
          ]
    const seed: OnLineLabel = {
      key: `pan-${g.label}-${g.wrapIndex}`,
      text: g.label,
      x: g.x,
      y: rotatedMids[0] ?? 0.5,
      angleDeg: -90,
      wrap: false,
    }
    placed.push(placeLabelAvoidingCollisions(seed, rotatedMids, placed, 'pan'))
  })

  drawnTilt.forEach((g, index) => {
    const rotatedMids =
      tiltGapMids.length === 0
        ? [0.5]
        : [
            ...tiltGapMids.slice(index % tiltGapMids.length),
            ...tiltGapMids.slice(0, index % tiltGapMids.length),
          ]
    const seed: OnLineLabel = {
      key: `tilt-${g.label}-${g.wrapIndex}`,
      text: g.label,
      x: rotatedMids[0] ?? 0.5,
      y: g.y,
      angleDeg: 0,
      wrap: false,
    }
    placed.push(placeLabelAvoidingCollisions(seed, rotatedMids, placed, 'tilt'))
  })

  return placed
}

function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number
): { x: number; y: number } {
  // 0° = beam-forward (up on pad); clockwise with increasing pan heading.
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  }
}

/** Sparse Center/Mid/Floor/Ceiling lines + beam-relative polar heading ring. */
function AxisGuideOverlay({
  guides,
  panX,
  tiltY,
}: {
  guides: MoverPadGuides
  panX: number
  tiltY: number
}) {
  const liveGuides = applyBeamRelativeTiltLabels(guides, {
    panPadX: panX,
    calibration: guides.calibration,
    mountOrientation: guides.mountOrientation,
  })
  const labels = buildOnLineLabels(liveGuides)
  const headingDeg = estimatePanHeadingDeg(panX, liveGuides)
  const elevation01 = estimateBeamElevation01(
    panX,
    tiltY,
    guides.calibration,
    guides.mountOrientation
  )
  const padYRaisesElev = tiltPadRaisesBeamElevation(
    panX,
    tiltY,
    guides.calibration,
    guides.mountOrientation
  )

  const cx = 50
  const cy = 50
  const ringR = 30
  // Beam-forward is fixed at top of ring (0°). Stage Front tick moves with pan:
  // at heading 0 it sits on beam-forward; at 180° it sits at the bottom.
  const stageFrontAngle = -headingDeg
  const beamTip = polarPoint(cx, cy, ringR, 0)
  const beamBase = polarPoint(cx, cy, ringR - 5.5, 0)
  const stageFront = polarPoint(cx, cy, ringR + 1.2, stageFrontAngle)
  const stageLeft = polarPoint(cx, cy, ringR + 0.6, stageFrontAngle - 90)
  const stageRight = polarPoint(cx, cy, ringR + 0.6, stageFrontAngle + 90)
  const stageRear = polarPoint(cx, cy, ringR + 0.6, stageFrontAngle + 180)

  const centerX =
    liveGuides.pan.find((g) => g.label === 'Center' && g.primary)?.x ?? 0.5

  // Elevation rail on pad right: Floor/Ceiling ends follow which pad-Y raises
  // beam elevation at the current pose (updates past zenith / hung / invert).
  const elevRailX = 0.92
  const elevLo = 0.12
  const elevHi = 0.88
  const ceilingY = padYRaisesElev ? elevHi : elevLo
  const floorY = padYRaisesElev ? elevLo : elevHi
  const elevMarkerY = floorY + elevation01 * (ceilingY - floorY)

  return (
    <GuideLayer>
      <GuideSvg viewBox="0 0 100 100" preserveAspectRatio="none">
        {/* Center pan only — no wrap / L / R / Rear verticals */}
        <line
          x1={centerX * 100}
          y1={0}
          x2={centerX * 100}
          y2={100}
          className="axis-strong"
        />
        {liveGuides.tilt
          .filter((g) => g.primary)
          .map((g) => (
            <line
              key={`tilt-${g.label}-${g.wrapIndex}`}
              x1={0}
              y1={(1 - g.y) * 100}
              x2={100}
              y2={(1 - g.y) * 100}
              className={
                g.label === 'Mid' || g.label === 'Ceiling' || g.label === 'Floor'
                  ? 'axis-strong'
                  : undefined
              }
            />
          ))}

        <circle cx={cx} cy={cy} r={ringR} className="polar-ring" />
        {/* Beam-forward notch (fixed at top) */}
        <line
          x1={beamBase.x}
          y1={beamBase.y}
          x2={beamTip.x}
          y2={beamTip.y}
          className="polar-beam"
        />
        <polygon
          points={`${beamTip.x},${beamTip.y - 0.2} ${beamTip.x - 1.6},${beamTip.y + 2.8} ${beamTip.x + 1.6},${beamTip.y + 2.8}`}
          className="polar-beam-head"
        />
        {/* Absolute stage ticks — rotate with pan heading */}
        <circle
          cx={stageFront.x}
          cy={stageFront.y}
          r="1.7"
          className="polar-stage-front"
        />
        <circle cx={stageLeft.x} cy={stageLeft.y} r="1.1" className="polar-stage" />
        <circle
          cx={stageRight.x}
          cy={stageRight.y}
          r="1.1"
          className="polar-stage"
        />
        <circle cx={stageRear.x} cy={stageRear.y} r="1.1" className="polar-stage" />

        {/* Beam-elevation rail — marker tracks world up/down at current pan */}
        <line
          x1={elevRailX * 100}
          y1={(1 - elevHi) * 100}
          x2={elevRailX * 100}
          y2={(1 - elevLo) * 100}
          className="elev-rail"
        />
        <line
          x1={elevRailX * 100 - 1.6}
          y1={(1 - elevMarkerY) * 100}
          x2={elevRailX * 100 + 1.6}
          y2={(1 - elevMarkerY) * 100}
          className="elev-marker"
        />

        <circle
          cx={guides.home.x * 100}
          cy={(1 - guides.home.y) * 100}
          r="2.2"
          className="home-dot"
        />
      </GuideSvg>
      {labels.map((label) => (
        <OnLineLabel
          key={label.key}
          $x={label.x}
          $y={label.y}
          $angle={label.angleDeg}
          $wrap={label.wrap}
        >
          {label.text}
        </OnLineLabel>
      ))}
      <PolarCaption $x={0.5} $y={0.5 + ringR / 100 + 0.08}>
        Beam ↑
      </PolarCaption>
      <PolarCaption
        $x={stageFront.x / 100}
        $y={1 - stageFront.y / 100}
        $strong
      >
        Stage F
      </PolarCaption>
      <PolarCaption $x={elevRailX} $y={ceilingY}>
        Ceiling
      </PolarCaption>
      <PolarCaption $x={elevRailX} $y={floorY}>
        Floor
      </PolarCaption>
    </GuideLayer>
  )
}

const GuideLayer = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
`

const GuideSvg = styled.svg`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;

  line {
    stroke: #ffffff28;
    stroke-width: 0.35;
    vector-effect: non-scaling-stroke;
  }

  line.axis-strong {
    stroke: #ffffff48;
    stroke-width: 0.45;
  }

  .polar-ring {
    fill: none;
    stroke: #ffffff30;
    stroke-width: 0.4;
    vector-effect: non-scaling-stroke;
  }

  .polar-beam {
    stroke: #9ec5ffaa;
    stroke-width: 0.55;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }

  .polar-beam-head {
    fill: #9ec5ffbb;
  }

  .polar-stage-front {
    fill: #f0d59acc;
    stroke: #f5e6c0ee;
    stroke-width: 0.25;
    vector-effect: non-scaling-stroke;
  }

  .polar-stage {
    fill: #ffffff40;
    stroke: #ffffff66;
    stroke-width: 0.2;
    vector-effect: non-scaling-stroke;
  }

  .elev-rail {
    stroke: #ffffff28;
    stroke-width: 0.35;
    vector-effect: non-scaling-stroke;
  }

  .elev-marker {
    stroke: #c8e0ffcc;
    stroke-width: 0.55;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }

  .home-dot {
    fill: #ffffff3a;
    stroke: #ffffff66;
    stroke-width: 0.35;
    vector-effect: non-scaling-stroke;
  }
`

const OnLineLabel = styled.span<{
  $x: number
  $y: number
  $angle: number
  $wrap: boolean
}>`
  position: absolute;
  left: ${(p) => p.$x * 100}%;
  top: ${(p) => (1 - p.$y) * 100}%;
  transform: translate(-50%, -50%) rotate(${(p) => p.$angle}deg);
  font-size: 0.5rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: ${(p) => (p.$wrap ? '#d2dce8aa' : '#e4ecf6cc')};
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  padding: 0.08rem 0.18rem;
  border-radius: 0.12rem;
  background: #00000088;
  text-shadow: 0 0 2px #000c;
`

const PolarCaption = styled.span<{
  $x: number
  $y: number
  $strong?: boolean
}>`
  position: absolute;
  left: ${(p) => p.$x * 100}%;
  top: ${(p) => (1 - p.$y) * 100}%;
  transform: translate(-50%, -50%);
  font-size: 0.45rem;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: ${(p) => (p.$strong ? '#f0d59add' : '#9ec5ffbb')};
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  pointer-events: none;
  text-shadow: 0 0 3px #000e;
`

const MoverControls = styled.div`
  width: max-content;
  max-width: max-content;
  height: 100%;
  align-self: stretch;
  flex-shrink: 0;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;
  background: #000b;
  border: 1px solid #ffffff22;
  border-radius: 0.35rem;
  padding: 0.25rem 0.3rem;
  scrollbar-width: thin;
  scrollbar-color: #7a7a7a99 #0000;

  &::-webkit-scrollbar {
    width: 7px;
  }

  &::-webkit-scrollbar-track {
    background: #0000;
  }

  &::-webkit-scrollbar-thumb {
    background: #7a7a7a99;
    border-radius: 999px;
  }
`

const ControlLabelRow = styled.div`
  display: flex;
  align-items: center;
  gap: 0.1rem;
  white-space: nowrap;
`

const ControlLabel = styled.div`
  font-size: 0.62rem;
  color: #cfd8e8;
  margin-bottom: 0.12rem;
  margin-top: 0.1rem;
  line-height: 1.1;
`

const SelectRow = styled.div`
  margin-bottom: 0.12rem;
`

const SpreadInput = styled.input`
  width: 100%;
  margin: 0;
  appearance: none;
  height: 0.72rem;
  background: transparent;
  cursor: pointer;

  &::-webkit-slider-runnable-track {
    height: 0.24rem;
    border-radius: 999px;
    background: linear-gradient(to right, #454f5e, #9fb6d5);
  }

  &::-webkit-slider-thumb {
    appearance: none;
    width: 0.52rem;
    height: 0.52rem;
    margin-top: -0.14rem;
    border-radius: 999px;
    border: 1px solid #000a;
    background: #d8e6ff;
  }
`

const ModeIconRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.18rem;
  width: 100%;
`

const IconToggle = styled.button<{ $active: boolean }>`
  width: 100%;
  border: 1px solid ${(props) => (props.$active ? '#8fb4ffbb' : '#ffffff33')};
  background: ${(props) => (props.$active ? '#1a3f7a' : '#101317')};
  color: ${(props) => (props.$active ? '#eaf2ff' : '#d9e3f2')};
  font-size: 1rem;
  line-height: 1;
  border-radius: 0.28rem;
  cursor: pointer;
  padding: 0.22rem 0.12rem;
  display: flex;
  align-items: center;
  justify-content: center;

  .MuiSvgIcon-root {
    font-size: inherit;
  }
`
