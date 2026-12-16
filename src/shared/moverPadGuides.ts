import {
  initMoverCalibration,
  type MoverBounds,
  type MoverCalibration,
  type Fixture,
} from './dmxFixtures'
import { mapAxisPhysicalDmxToNormalized } from './dmxUtil'
import { moverBoundsLookCalibrated } from './moverBoundsMath'

export type MoverPadPanGuide = {
  x: number
  label: string
  /** Calibrated instance (wrapIndex 0). Wraps are additional 360° repeats. */
  primary: boolean
  wrapIndex: number
}

export type MoverPadTiltGuide = {
  y: number
  label: string
  primary: boolean
  wrapIndex: number
}

export type MoverPadDiagonal = {
  x1: number
  y1: number
  x2: number
  y2: number
}

export type MoverPadGuides = {
  pan: MoverPadPanGuide[]
  tilt: MoverPadTiltGuide[]
  diagonals: MoverPadDiagonal[]
  /**
   * Soft home marker at pan.home × tilt.home (calibrated rest),
   * not the geometric pad center and not pan.front (“Center”).
   */
  home: { x: number; y: number }
}

export type MoverPadGuideFixture = {
  calibration?: MoverCalibration
  bounds?: MoverBounds
  mountOrientation?: Fixture['moverMountOrientation']
}

const GUIDE_DEDUP_EPS = 0.018

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(1, Math.max(0, value))
}

function average(values: number[]): number {
  if (values.length === 0) return 0.5
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

function panNorm(dmx: number, cal: MoverCalibration['pan']): number {
  return mapAxisPhysicalDmxToNormalized(dmx, cal)
}

function tiltNorm(dmx: number, cal: MoverCalibration['tilt']): number {
  return mapAxisPhysicalDmxToNormalized(dmx, cal)
}

function leftPanDmx(cal: MoverCalibration, bounds?: MoverBounds): number {
  if (moverBoundsLookCalibrated(bounds) && bounds !== undefined) {
    return (Number(bounds.topLeft.pan) + Number(bounds.bottomLeft.pan)) / 2
  }
  return cal.pan.min
}

function rightPanDmx(cal: MoverCalibration, bounds?: MoverBounds): number {
  if (moverBoundsLookCalibrated(bounds) && bounds !== undefined) {
    return (Number(bounds.topRight.pan) + Number(bounds.bottomRight.pan)) / 2
  }
  return cal.pan.max
}

/** Vertical tilt anchor toward stage-back / upstage (ceiling upright, floor hung). */
function rearTiltDmx(
  cal: MoverCalibration,
  mountOrientation: Fixture['moverMountOrientation'] | undefined
): number {
  return mountOrientation === 'inverted' ? cal.tilt.down : cal.tilt.up
}

function clampPanRangeDeg(rangeDeg: number): number {
  if (!Number.isFinite(rangeDeg)) return 540
  return Math.max(45, Math.min(1440, rangeDeg))
}

function clampTiltRangeDeg(rangeDeg: number): number {
  if (!Number.isFinite(rangeDeg)) return 270
  return Math.max(30, Math.min(720, rangeDeg))
}

/**
 * Emit the calibrated guide plus every ±360° repeat that still lands on the pad.
 * Pad 0..1 spans `rangeDeg` of travel (Free Aim min→max).
 */
function expandAxisWraps(
  primaries: ReadonlyArray<{ value: number; label: string }>,
  rangeDeg: number,
  axis: 'pan' | 'tilt'
): Array<{ value: number; label: string; primary: boolean; wrapIndex: number }> {
  const minFullTurn = axis === 'pan' ? 360 : 360
  const out: Array<{
    value: number
    label: string
    primary: boolean
    wrapIndex: number
  }> = []

  if (rangeDeg < minFullTurn + 0.5) {
    for (const p of primaries) {
      out.push({
        value: clamp01(p.value),
        label: p.label,
        primary: true,
        wrapIndex: 0,
      })
    }
    return out
  }

  const step = 360 / rangeDeg
  for (const p of primaries) {
    const base = clamp01(p.value)
    const kMin = Math.ceil((0 - base) / step - 1e-9)
    const kMax = Math.floor((1 - base) / step + 1e-9)
    for (let k = kMin; k <= kMax; k++) {
      const value = clamp01(base + k * step)
      const dup = out.some(
        (g) =>
          g.label === p.label && Math.abs(g.value - value) < GUIDE_DEDUP_EPS
      )
      if (dup) continue
      out.push({
        value,
        label: p.label,
        primary: k === 0,
        wrapIndex: k,
      })
    }
  }

  return out.sort((a, b) => a.value - b.value)
}

/**
 * Map each fixture's mover calibration (and bound corners when set) into Free Aim
 * pad coordinates (same mapping as {@link mapNormalizedToAxisPhysicalDmx}).
 * Multiple fixtures → average each named primary, then expand 360° wraps from rangeDeg.
 */
export function computeMoverPadGuides(
  fixtures: ReadonlyArray<MoverPadGuideFixture>
): MoverPadGuides {
  const sources =
    fixtures.length > 0
      ? fixtures
      : [{ calibration: initMoverCalibration() }]

  /** Vertical “Center” = pan.front (forward pan), not labeled Front. */
  const centerXs: number[] = []
  const rearXs: number[] = []
  const leftXs: number[] = []
  const rightXs: number[] = []
  const panHomeXs: number[] = []
  /** Horizontal “Front” = tilt.forward (audience / forward-facing tilt). */
  const frontYs: number[] = []
  const midYs: number[] = []
  const rearYs: number[] = []
  const tiltHomeYs: number[] = []
  const panRangeDegs: number[] = []
  const tiltRangeDegs: number[] = []
  const diagA: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  const diagB: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

  for (const source of sources) {
    const cal = source.calibration ?? initMoverCalibration()
    const pan = cal.pan
    const tilt = cal.tilt
    const bounds = source.bounds

    centerXs.push(panNorm(pan.front, pan))
    rearXs.push(panNorm(pan.back, pan))
    leftXs.push(panNorm(leftPanDmx(cal, bounds), pan))
    rightXs.push(panNorm(rightPanDmx(cal, bounds), pan))
    panHomeXs.push(panNorm(pan.home, pan))
    panRangeDegs.push(clampPanRangeDeg(Number(pan.rangeDeg)))

    frontYs.push(tiltNorm(tilt.forward, tilt))
    midYs.push(tiltNorm(tilt.home, tilt))
    rearYs.push(tiltNorm(rearTiltDmx(cal, source.mountOrientation), tilt))
    tiltHomeYs.push(tiltNorm(tilt.home, tilt))
    tiltRangeDegs.push(clampTiltRangeDeg(Number(tilt.rangeDeg)))

    if (moverBoundsLookCalibrated(bounds) && bounds !== undefined) {
      const tl = {
        x: panNorm(bounds.topLeft.pan, pan),
        y: tiltNorm(bounds.topLeft.tilt, tilt),
      }
      const tr = {
        x: panNorm(bounds.topRight.pan, pan),
        y: tiltNorm(bounds.topRight.tilt, tilt),
      }
      const bl = {
        x: panNorm(bounds.bottomLeft.pan, pan),
        y: tiltNorm(bounds.bottomLeft.tilt, tilt),
      }
      const br = {
        x: panNorm(bounds.bottomRight.pan, pan),
        y: tiltNorm(bounds.bottomRight.tilt, tilt),
      }
      diagA.push({ x1: tl.x, y1: tl.y, x2: br.x, y2: br.y })
      diagB.push({ x1: tr.x, y1: tr.y, x2: bl.x, y2: bl.y })
    }
  }

  const panPrimaries = [
    { value: clamp01(average(rearXs)), label: 'Rear' },
    { value: clamp01(average(leftXs)), label: 'Left' },
    { value: clamp01(average(centerXs)), label: 'Center' },
    { value: clamp01(average(rightXs)), label: 'Right' },
  ]
  const tiltPrimaries = [
    { value: clamp01(average(frontYs)), label: 'Front' },
    { value: clamp01(average(midYs)), label: 'Mid' },
    { value: clamp01(average(rearYs)), label: 'Rear' },
  ]

  const panRangeDeg = average(panRangeDegs)
  const tiltRangeDeg = average(tiltRangeDegs)

  const panGuides: MoverPadPanGuide[] = expandAxisWraps(
    panPrimaries,
    panRangeDeg,
    'pan'
  ).map((g) => ({
    x: g.value,
    label: g.label,
    primary: g.primary,
    wrapIndex: g.wrapIndex,
  }))

  const tiltGuides: MoverPadTiltGuide[] = expandAxisWraps(
    tiltPrimaries,
    tiltRangeDeg,
    'tilt'
  ).map((g) => ({
    y: g.value,
    label: g.label,
    primary: g.primary,
    wrapIndex: g.wrapIndex,
  }))

  const home = {
    x: clamp01(average(panHomeXs)),
    y: clamp01(average(tiltHomeYs)),
  }

  let diagonals: MoverPadDiagonal[]
  if (diagA.length > 0 && diagB.length > 0) {
    diagonals = [
      {
        x1: clamp01(average(diagA.map((d) => d.x1))),
        y1: clamp01(average(diagA.map((d) => d.y1))),
        x2: clamp01(average(diagA.map((d) => d.x2))),
        y2: clamp01(average(diagA.map((d) => d.y2))),
      },
      {
        x1: clamp01(average(diagB.map((d) => d.x1))),
        y1: clamp01(average(diagB.map((d) => d.y1))),
        x2: clamp01(average(diagB.map((d) => d.x2))),
        y2: clamp01(average(diagB.map((d) => d.y2))),
      },
    ]
  } else {
    const leftX =
      panGuides.find((g) => g.label === 'Left' && g.primary)?.x ?? 0
    const rightX =
      panGuides.find((g) => g.label === 'Right' && g.primary)?.x ?? 1
    const frontY =
      tiltGuides.find((g) => g.label === 'Front' && g.primary)?.y ?? 0
    const rearY =
      tiltGuides.find((g) => g.label === 'Rear' && g.primary)?.y ?? 1
    diagonals = [
      { x1: leftX, y1: frontY, x2: rightX, y2: rearY },
      { x1: leftX, y1: rearY, x2: rightX, y2: frontY },
    ]
  }

  return {
    pan: panGuides,
    tilt: tiltGuides,
    diagonals,
    home,
  }
}
