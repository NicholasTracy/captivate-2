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
/** Minimum pad separation between Mid and Front/Rear (or Center and Left/Right). */
const GUIDE_MIN_SEP = 0.04

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(1, Math.max(0, value))
}

function average(values: number[]): number {
  if (values.length === 0) return 0.5
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

function clampPanRangeDeg(rangeDeg: number): number {
  if (!Number.isFinite(rangeDeg)) return 540
  return Math.max(45, Math.min(1440, rangeDeg))
}

function clampTiltRangeDeg(rangeDeg: number): number {
  if (!Number.isFinite(rangeDeg)) return 270
  return Math.max(30, Math.min(720, rangeDeg))
}

function axisSpan(min: number, max: number): number {
  return Math.max(1e-6, Math.abs(max - min))
}

/** DMX delta for a signed degree offset along increasing DMX using rangeDeg. */
function dmxDeltaForDegrees(
  degrees: number,
  min: number,
  max: number,
  rangeDeg: number
): number {
  return (degrees / Math.max(1e-6, rangeDeg)) * axisSpan(min, max)
}

function clampIntoAxis(dmx: number, min: number, max: number): number {
  const low = Math.min(min, max)
  const high = Math.max(min, max)
  if (!Number.isFinite(dmx)) return (low + high) / 2
  return Math.min(high, Math.max(low, dmx))
}

/**
 * Offset `base` by `degrees` toward `toward` (sign from toward−base).
 * Falls back to `fallbackSign` (+1/−1) when toward ≈ base.
 */
function offsetDmxByDegrees(
  base: number,
  degrees: number,
  toward: number,
  min: number,
  max: number,
  rangeDeg: number,
  fallbackSign = 1
): number {
  const rawSign = Math.sign(toward - base)
  const sign = rawSign === 0 ? fallbackSign : rawSign
  return clampIntoAxis(
    base + sign * dmxDeltaForDegrees(Math.abs(degrees), min, max, rangeDeg),
    min,
    max
  )
}

/** Same Free Aim pad space as {@link mapRawPadToIdealDmx}: 0.5 = pan.front. */
function panNorm(dmx: number, cal: MoverCalibration['pan']): number {
  return mapAxisPhysicalDmxToNormalized(dmx, {
    min: cal.min,
    max: cal.max,
    invert: cal.invert === true,
    center: cal.front,
  })
}

/** Same Free Aim pad space as {@link mapRawPadToIdealDmx}: 0.5 = tilt.home. */
function tiltNorm(dmx: number, cal: MoverCalibration['tilt']): number {
  return mapAxisPhysicalDmxToNormalized(dmx, {
    min: cal.min,
    max: cal.max,
    invert: cal.invert === true,
    center: cal.home,
  })
}

/**
 * Straight up/down by mount — Mid / origin for ±90° Front & Rear.
 * Upright → ceiling (up); hung → floor (down).
 */
function midTiltDmx(
  cal: MoverCalibration,
  mountOrientation: Fixture['moverMountOrientation'] | undefined
): number {
  const upright =
    mountOrientation === 'inverted' ? Number(cal.tilt.down) : Number(cal.tilt.up)
  if (Number.isFinite(upright)) {
    return clampIntoAxis(upright, cal.tilt.min, cal.tilt.max)
  }
  return clampIntoAxis(Number(cal.tilt.home), cal.tilt.min, cal.tilt.max)
}

/**
 * Tilt guides from Mid (vertical) ± 90° of travel:
 * Front toward the forward cal, Rear on the opposite side of Mid.
 */
function tiltGuideDmxs(
  cal: MoverCalibration,
  mountOrientation: Fixture['moverMountOrientation'] | undefined
): { front: number; mid: number; rear: number } {
  const tilt = cal.tilt
  const rangeDeg = clampTiltRangeDeg(Number(tilt.rangeDeg))
  const mid = midTiltDmx(cal, mountOrientation)
  const forward = clampIntoAxis(Number(tilt.forward), tilt.min, tilt.max)
  const front = offsetDmxByDegrees(
    mid,
    90,
    forward,
    tilt.min,
    tilt.max,
    rangeDeg,
    1
  )
  const rear = offsetDmxByDegrees(
    mid,
    90,
    mid - (forward - mid),
    tilt.min,
    tilt.max,
    rangeDeg,
    -1
  )
  return { front, mid, rear }
}

/**
 * Pan guides from known cal positions + degrees of travel.
 * Center = front; Rear = back or +180°; Left/Right = bounds or ±90° from Center.
 */
function panGuideDmxs(
  cal: MoverCalibration,
  bounds?: MoverBounds
): { left: number; center: number; right: number; rear: number } {
  const pan = cal.pan
  const rangeDeg = clampPanRangeDeg(Number(pan.rangeDeg))
  const center = clampIntoAxis(Number(pan.front), pan.min, pan.max)
  const back = clampIntoAxis(Number(pan.back), pan.min, pan.max)

  const rear =
    Math.abs(back - center) > 1e-3
      ? back
      : offsetDmxByDegrees(center, 180, pan.max, pan.min, pan.max, rangeDeg, 1)

  let left: number
  let right: number
  if (moverBoundsLookCalibrated(bounds) && bounds !== undefined) {
    left = (Number(bounds.topLeft.pan) + Number(bounds.bottomLeft.pan)) / 2
    right = (Number(bounds.topRight.pan) + Number(bounds.bottomRight.pan)) / 2
  } else {
    left = offsetDmxByDegrees(
      center,
      90,
      pan.min,
      pan.min,
      pan.max,
      rangeDeg,
      -1
    )
    right = offsetDmxByDegrees(
      center,
      90,
      pan.max,
      pan.min,
      pan.max,
      rangeDeg,
      1
    )
  }

  return {
    left: clampIntoAxis(left, pan.min, pan.max),
    center,
    right: clampIntoAxis(right, pan.min, pan.max),
    rear: clampIntoAxis(rear, pan.min, pan.max),
  }
}

/**
 * Emit the calibrated guide plus every ±360° repeat that still lands on the pad.
 * Expands in DMX (uniform degrees across min→max), then converts to Free Aim pad space.
 */
function expandDmxWraps(options: {
  primaries: ReadonlyArray<{ dmx: number; label: string }>
  rangeDeg: number
  min: number
  max: number
  toPad: (dmx: number) => number
}): Array<{ value: number; label: string; primary: boolean; wrapIndex: number }> {
  const { primaries, rangeDeg, min, max, toPad } = options
  const out: Array<{
    value: number
    label: string
    primary: boolean
    wrapIndex: number
  }> = []

  const low = Math.min(min, max)
  const high = Math.max(min, max)
  const span = Math.max(1e-6, Math.abs(max - min))

  if (rangeDeg < 360.5) {
    for (const p of primaries) {
      out.push({
        value: clamp01(toPad(p.dmx)),
        label: p.label,
        primary: true,
        wrapIndex: 0,
      })
    }
    return dedupeCloseGuides(out.sort((a, b) => a.value - b.value))
  }

  const stepDmx = (360 / rangeDeg) * span
  for (const p of primaries) {
    const base = Math.min(high, Math.max(low, p.dmx))
    const kMin = Math.ceil((low - base) / stepDmx - 1e-9)
    const kMax = Math.floor((high - base) / stepDmx + 1e-9)
    for (let k = kMin; k <= kMax; k++) {
      const dmx = base + k * stepDmx
      if (dmx < low - 1e-6 || dmx > high + 1e-6) continue
      const value = clamp01(toPad(dmx))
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

  return dedupeCloseGuides(out.sort((a, b) => a.value - b.value))
}

/**
 * Drop guides that land on top of another. Prefer primaries over wraps, then
 * Mid/Center over other labels so Front/Rear never sit on Mid.
 */
function dedupeCloseGuides<
  T extends { value: number; label: string; primary: boolean; wrapIndex: number }
>(guides: T[]): T[] {
  const rank = (guide: T): number => {
    let score = guide.primary ? 10 : 0
    if (guide.label === 'Mid' || guide.label === 'Center') score += 3
    else if (
      guide.label === 'Front' ||
      guide.label === 'Left' ||
      guide.label === 'Right'
    )
      score += 2
    else score += 1
    return score
  }

  const kept: T[] = []
  for (const guide of guides) {
    const clashIndex = kept.findIndex(
      (other) => Math.abs(other.value - guide.value) < GUIDE_MIN_SEP
    )
    if (clashIndex < 0) {
      kept.push(guide)
      continue
    }
    if (rank(guide) > rank(kept[clashIndex]!)) {
      kept[clashIndex] = guide
    }
  }
  return kept
}

/**
 * Map each fixture's mover calibration (and bound corners when set) into Free Aim
 * pad coordinates. Guide DMX values are derived from cal anchors ± degrees of
 * travel (Front/Rear = Mid ± 90°; pan L/R/C from front + travel), then expanded
 * for 360° wraps from rangeDeg.
 */
export function computeMoverPadGuides(
  fixtures: ReadonlyArray<MoverPadGuideFixture>
): MoverPadGuides {
  const sources =
    fixtures.length > 0
      ? fixtures
      : [{ calibration: initMoverCalibration() }]

  const centerDmxs: number[] = []
  const rearPanDmxs: number[] = []
  const leftDmxs: number[] = []
  const rightDmxs: number[] = []
  const panHomeXs: number[] = []
  const frontDmxs: number[] = []
  const midDmxs: number[] = []
  const rearTiltDmxs: number[] = []
  const tiltHomeYs: number[] = []
  const panRangeDegs: number[] = []
  const tiltRangeDegs: number[] = []
  const panMins: number[] = []
  const panMaxs: number[] = []
  const tiltMins: number[] = []
  const tiltMaxs: number[] = []
  const panCals: MoverCalibration['pan'][] = []
  const tiltCals: MoverCalibration['tilt'][] = []
  const diagA: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  const diagB: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

  for (const source of sources) {
    const cal = source.calibration ?? initMoverCalibration()
    const pan = cal.pan
    const tilt = cal.tilt
    const bounds = source.bounds

    const panGuides = panGuideDmxs(cal, bounds)
    const tiltGuides = tiltGuideDmxs(cal, source.mountOrientation)

    centerDmxs.push(panGuides.center)
    rearPanDmxs.push(panGuides.rear)
    leftDmxs.push(panGuides.left)
    rightDmxs.push(panGuides.right)
    panHomeXs.push(panNorm(pan.home, pan))
    panRangeDegs.push(clampPanRangeDeg(Number(pan.rangeDeg)))
    panMins.push(Number(pan.min))
    panMaxs.push(Number(pan.max))
    panCals.push(pan)

    frontDmxs.push(tiltGuides.front)
    midDmxs.push(tiltGuides.mid)
    rearTiltDmxs.push(tiltGuides.rear)
    tiltHomeYs.push(tiltNorm(tilt.home, tilt))
    tiltRangeDegs.push(clampTiltRangeDeg(Number(tilt.rangeDeg)))
    tiltMins.push(Number(tilt.min))
    tiltMaxs.push(Number(tilt.max))
    tiltCals.push(tilt)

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

  const avgPan: MoverCalibration['pan'] = {
    min: average(panMins),
    max: average(panMaxs),
    front: average(centerDmxs),
    back: average(rearPanDmxs),
    home: average(panCals.map((p) => Number(p.home))),
    rangeDeg: average(panRangeDegs),
    invert: panCals.some((p) => p.invert === true),
  }
  const avgTilt: MoverCalibration['tilt'] = {
    min: average(tiltMins),
    max: average(tiltMaxs),
    down: average(tiltCals.map((t) => Number(t.down))),
    forward: average(frontDmxs),
    up: average(tiltCals.map((t) => Number(t.up))),
    home: average(tiltCals.map((t) => Number(t.home))),
    rangeDeg: average(tiltRangeDegs),
    invert: tiltCals.some((t) => t.invert === true),
  }

  const panPrimaries = [
    { dmx: average(rearPanDmxs), label: 'Rear' },
    { dmx: average(leftDmxs), label: 'Left' },
    { dmx: average(centerDmxs), label: 'Center' },
    { dmx: average(rightDmxs), label: 'Right' },
  ]
  const tiltPrimaries = [
    { dmx: average(frontDmxs), label: 'Front' },
    { dmx: average(midDmxs), label: 'Mid' },
    { dmx: average(rearTiltDmxs), label: 'Rear' },
  ]

  const panGuides: MoverPadPanGuide[] = expandDmxWraps({
    primaries: panPrimaries,
    rangeDeg: avgPan.rangeDeg,
    min: avgPan.min,
    max: avgPan.max,
    toPad: (dmx) => panNorm(dmx, avgPan),
  }).map((g) => ({
    x: g.value,
    label: g.label,
    primary: g.primary,
    wrapIndex: g.wrapIndex,
  }))

  const tiltGuidesOut: MoverPadTiltGuide[] = expandDmxWraps({
    primaries: tiltPrimaries,
    rangeDeg: avgTilt.rangeDeg,
    min: avgTilt.min,
    max: avgTilt.max,
    toPad: (dmx) => tiltNorm(dmx, avgTilt),
  }).map((g) => ({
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
      tiltGuidesOut.find((g) => g.label === 'Front' && g.primary)?.y ?? 0
    const rearY =
      tiltGuidesOut.find((g) => g.label === 'Rear' && g.primary)?.y ?? 1
    diagonals = [
      { x1: leftX, y1: frontY, x2: rightX, y2: rearY },
      { x1: leftX, y1: rearY, x2: rightX, y2: frontY },
    ]
  }

  return {
    pan: panGuides,
    tilt: tiltGuidesOut,
    diagonals,
    home,
  }
}
