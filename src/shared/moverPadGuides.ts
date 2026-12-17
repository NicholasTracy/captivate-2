import {
  initMoverCalibration,
  type MoverBounds,
  type MoverCalibration,
  type Fixture,
  type MoverMountOrientation,
} from './dmxFixtures'
import {
  mapAxisPhysicalDmxToNormalized,
  mapNormalizedToAxisPhysicalDmx,
} from './dmxUtil'
import { moverBoundsLookCalibrated } from './moverBoundsMath'
import { beamDirectionFromPanTiltDmx } from './moverKinematics'

export type MoverPadPanGuide = {
  x: number
  label: string
  /** Calibrated instance (wrapIndex 0). Wraps omitted — polar overlay shows heading. */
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
  /** Kept empty — beam-relative polar overlay replaces diagonal crosshairs. */
  diagonals: MoverPadDiagonal[]
  /**
   * Soft home marker at pan.home × tilt.home (calibrated rest),
   * not the geometric pad center and not pan.front (“Center”).
   */
  home: { x: number; y: number }
  /** Averaged cal used for live beam-relative Floor/Ceiling + elevation. */
  calibration: MoverCalibration
  /** Dominant mount among sources (`inverted` if any hung). */
  mountOrientation?: MoverMountOrientation
}

export type MoverPadGuideFixture = {
  calibration?: MoverCalibration
  bounds?: MoverBounds
  mountOrientation?: Fixture['moverMountOrientation']
}

/** Minimum pad separation between Mid and Floor/Ceiling (or Center and L/R). */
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
 * Straight up/down by mount — Mid / origin for ±90° Floor & Ceiling.
 * Upright → ceiling reference (up); hung → floor reference (down).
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
 * Tilt detent geometry from Mid (vertical by mount) ± 90° of travel toward
 * `tilt.up` / `tilt.down`. Live Floor/Ceiling *labels* are assigned by
 * {@link applyBeamRelativeTiltLabels} from beam elevation at the current pan.
 */
function tiltGuideDmxs(
  cal: MoverCalibration,
  mountOrientation: Fixture['moverMountOrientation'] | undefined
): { ceiling: number; mid: number; floor: number } {
  const tilt = cal.tilt
  const rangeDeg = clampTiltRangeDeg(Number(tilt.rangeDeg))
  const mid = midTiltDmx(cal, mountOrientation)
  const up = clampIntoAxis(Number(tilt.up), tilt.min, tilt.max)
  const down = clampIntoAxis(Number(tilt.down), tilt.min, tilt.max)
  const ceiling = offsetDmxByDegrees(mid, 90, up, tilt.min, tilt.max, rangeDeg, 1)
  const floor = offsetDmxByDegrees(mid, 90, down, tilt.min, tilt.max, rangeDeg, -1)
  return { ceiling, mid, floor }
}

/**
 * Pan guides from known cal positions + degrees of travel.
 * Center = front; Rear = back or +180°; Left/Right = bounds or ±90° from Center.
 * Used for detents + heading; wrap lines are not drawn (polar overlay).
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

/** Primaries only — no ±360° wrap duplicates (polar ring communicates heading). */
function emitPrimaries(options: {
  primaries: ReadonlyArray<{ dmx: number; label: string }>
  toPad: (dmx: number) => number
}): Array<{ value: number; label: string; primary: boolean; wrapIndex: number }> {
  const out = options.primaries.map((p) => ({
    value: clamp01(options.toPad(p.dmx)),
    label: p.label,
    primary: true,
    wrapIndex: 0,
  }))
  return dedupeCloseGuides(out.sort((a, b) => a.value - b.value))
}

/**
 * Drop guides that land on top of another. Prefer Mid/Center, then Floor/Ceiling
 * / Left / Right, so stacked labels never sit on Mid.
 */
function dedupeCloseGuides<
  T extends { value: number; label: string; primary: boolean; wrapIndex: number }
>(guides: T[]): T[] {
  const rank = (guide: T): number => {
    let score = guide.primary ? 10 : 0
    if (guide.label === 'Mid' || guide.label === 'Center') score += 3
    else if (
      guide.label === 'Floor' ||
      guide.label === 'Ceiling' ||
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
 * Re-assign Floor/Ceiling from current pan by which tilt pose aims the beam
 * more toward world ceiling (higher beam.y) vs floor. Updates with beam
 * orientation (pan + mount), not fixed Mid±90° name tags.
 */
export function applyBeamRelativeTiltLabels(
  guides: MoverPadGuides,
  options: {
    panPadX: number
    calibration: MoverCalibration
    mountOrientation?: MoverMountOrientation
  }
): MoverPadGuides {
  const cal = options.calibration
  const pan = cal.pan
  const tilt = cal.tilt
  const panDmx = mapNormalizedToAxisPhysicalDmx(clamp01(options.panPadX), {
    min: pan.min,
    max: pan.max,
    invert: pan.invert === true,
    center: pan.front,
  })

  const beamYForPadY = (padY: number): number => {
    const tiltDmx = mapNormalizedToAxisPhysicalDmx(clamp01(padY), {
      min: tilt.min,
      max: tilt.max,
      invert: tilt.invert === true,
      center: tilt.home,
    })
    return beamDirectionFromPanTiltDmx({
      panDmx,
      tiltDmx,
      mountOrientation: options.mountOrientation,
      calibration: cal,
    }).y
  }

  const midGuide = guides.tilt.find((g) => g.primary && g.label === 'Mid')
  const midBeamY =
    midGuide !== undefined ? beamYForPadY(midGuide.y) : 0

  const scored = guides.tilt
    .filter((g) => g.primary && g.label !== 'Mid')
    .map((g) => ({ guide: g, beamY: beamYForPadY(g.y) }))
    .sort((a, b) => a.beamY - b.beamY)

  if (scored.length === 0) {
    return guides
  }

  // Two+ guides: lowest beam.y = Floor, highest = Ceiling (updates with pan /
  // mount / rotation). Single remaining guide (Mid at travel extreme): label
  // vs Mid beam elevation.
  const floorGuide =
    scored.length >= 2
      ? scored[0]!.guide
      : scored[0]!.beamY < midBeamY
        ? scored[0]!.guide
        : null
  const ceilingGuide =
    scored.length >= 2
      ? scored[scored.length - 1]!.guide
      : scored[0]!.beamY >= midBeamY
        ? scored[0]!.guide
        : null

  const nextTilt = guides.tilt.map((g) => {
    if (!g.primary || g.label === 'Mid') return g
    if (
      floorGuide !== null &&
      g.y === floorGuide.y &&
      g.wrapIndex === floorGuide.wrapIndex
    ) {
      return { ...g, label: 'Floor' }
    }
    if (
      ceilingGuide !== null &&
      g.y === ceilingGuide.y &&
      g.wrapIndex === ceilingGuide.wrapIndex
    ) {
      return { ...g, label: 'Ceiling' }
    }
    return g
  })

  return { ...guides, tilt: nextTilt }
}

function beamYAtPad(
  panPadX: number,
  tiltPadY: number,
  calibration: MoverCalibration,
  mountOrientation?: MoverMountOrientation
): number {
  const pan = calibration.pan
  const tilt = calibration.tilt
  const panDmx = mapNormalizedToAxisPhysicalDmx(clamp01(panPadX), {
    min: pan.min,
    max: pan.max,
    invert: pan.invert === true,
    center: pan.front,
  })
  const tiltDmx = mapNormalizedToAxisPhysicalDmx(clamp01(tiltPadY), {
    min: tilt.min,
    max: tilt.max,
    invert: tilt.invert === true,
    center: tilt.home,
  })
  return beamDirectionFromPanTiltDmx({
    panDmx,
    tiltDmx,
    mountOrientation,
    calibration,
  }).y
}

/**
 * Beam elevation 0 = aimed most toward floor, 1 = most toward ceiling, at the
 * current pan. Uses world beam.y over the tilt travel. Hung mounts flip via
 * {@link beamDirectionFromPanTiltDmx}.
 */
export function estimateBeamElevation01(
  panPadX: number,
  tiltPadY: number,
  calibration: MoverCalibration,
  mountOrientation?: MoverMountOrientation
): number {
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (let i = 0; i <= 24; i++) {
    const y = beamYAtPad(panPadX, i / 24, calibration, mountOrientation)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }

  const beamY = beamYAtPad(panPadX, tiltPadY, calibration, mountOrientation)
  const span = Math.max(1e-6, maxY - minY)
  return clamp01((beamY - minY) / span)
}

/**
 * True when increasing tilt pad Y raises beam elevation (toward ceiling) at
 * the current pan/tilt. Past zenith / invert / hung can flip this — used so
 * Floor/Ceiling edge chrome tracks beam orientation.
 */
export function tiltPadRaisesBeamElevation(
  panPadX: number,
  tiltPadY: number,
  calibration: MoverCalibration,
  mountOrientation?: MoverMountOrientation
): boolean {
  const y0 = clamp01(tiltPadY)
  const lo = beamYAtPad(panPadX, Math.max(0, y0 - 0.04), calibration, mountOrientation)
  const hi = beamYAtPad(panPadX, Math.min(1, y0 + 0.04), calibration, mountOrientation)
  return hi >= lo
}

/**
 * Estimate pan heading in degrees from Free Aim pad X.
 * 0 = facing stage Front (Center), +90 ≈ Right, −90 ≈ Left, ±180 ≈ Rear.
 */
export function estimatePanHeadingDeg(
  padX: number,
  guides: MoverPadGuides
): number {
  const primaries = guides.pan.filter((g) => g.primary)
  const center = primaries.find((g) => g.label === 'Center')?.x ?? 0.5
  const left = primaries.find((g) => g.label === 'Left')?.x
  const right = primaries.find((g) => g.label === 'Right')?.x
  const rear = primaries.find((g) => g.label === 'Rear')?.x

  const anchors: Array<{ x: number; deg: number }> = [{ x: center, deg: 0 }]
  if (right !== undefined) anchors.push({ x: right, deg: 90 })
  if (left !== undefined) anchors.push({ x: left, deg: -90 })
  if (rear !== undefined) {
    anchors.push({ x: rear, deg: rear >= center ? 180 : -180 })
  }
  anchors.sort((a, b) => a.x - b.x)

  const x = clamp01(padX)
  if (x <= anchors[0]!.x) return anchors[0]!.deg
  const last = anchors[anchors.length - 1]!
  if (x >= last.x) return last.deg

  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i]!
    const b = anchors[i + 1]!
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / Math.max(1e-6, b.x - a.x)
      return a.deg + t * (b.deg - a.deg)
    }
  }
  return 0
}

/**
 * Map each fixture's mover calibration into Free Aim pad coordinates.
 * Tilt: Mid + Floor/Ceiling at ±90° toward down/up. Pan: L/C/R/Rear for
 * detents + heading (no wrap lines — polar overlay).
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
  const ceilingDmxs: number[] = []
  const midDmxs: number[] = []
  const floorDmxs: number[] = []
  const tiltHomeYs: number[] = []
  const panRangeDegs: number[] = []
  const tiltRangeDegs: number[] = []
  const panMins: number[] = []
  const panMaxs: number[] = []
  const tiltMins: number[] = []
  const tiltMaxs: number[] = []
  const panCals: MoverCalibration['pan'][] = []
  const tiltCals: MoverCalibration['tilt'][] = []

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

    ceilingDmxs.push(tiltGuides.ceiling)
    midDmxs.push(tiltGuides.mid)
    floorDmxs.push(tiltGuides.floor)
    tiltHomeYs.push(tiltNorm(tilt.home, tilt))
    tiltRangeDegs.push(clampTiltRangeDeg(Number(tilt.rangeDeg)))
    tiltMins.push(Number(tilt.min))
    tiltMaxs.push(Number(tilt.max))
    tiltCals.push(tilt)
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
    forward: average(tiltCals.map((t) => Number(t.forward))),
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
    { dmx: average(ceilingDmxs), label: 'Ceiling' },
    { dmx: average(midDmxs), label: 'Mid' },
    { dmx: average(floorDmxs), label: 'Floor' },
  ]

  const panGuides: MoverPadPanGuide[] = emitPrimaries({
    primaries: panPrimaries,
    toPad: (dmx) => panNorm(dmx, avgPan),
  }).map((g) => ({
    x: g.value,
    label: g.label,
    primary: g.primary,
    wrapIndex: g.wrapIndex,
  }))

  const tiltGuidesOut: MoverPadTiltGuide[] = emitPrimaries({
    primaries: tiltPrimaries,
    toPad: (dmx) => tiltNorm(dmx, avgTilt),
  }).map((g) => ({
    y: g.value,
    label: g.label,
    primary: g.primary,
    wrapIndex: g.wrapIndex,
  }))

  const hung = sources.some((s) => s.mountOrientation === 'inverted')

  return {
    pan: panGuides,
    tilt: tiltGuidesOut,
    diagonals: [],
    home: {
      x: clamp01(average(panHomeXs)),
      y: clamp01(average(tiltHomeYs)),
    },
    calibration: {
      pan: avgPan,
      tilt: avgTilt,
    },
    mountOrientation: hung ? 'inverted' : 'upright',
  }
}
