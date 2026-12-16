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
    return out.sort((a, b) => a.value - b.value)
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

  return out.sort((a, b) => a.value - b.value)
}

/**
 * Map each fixture's mover calibration (and bound corners when set) into Free Aim
 * pad coordinates (piecewise: pan 0.5→front, tilt 0.5→home — same as
 * {@link mapRawPadToIdealDmx}). Multiple fixtures → average each named primary,
 * then expand 360° wraps from rangeDeg.
 */
export function computeMoverPadGuides(
  fixtures: ReadonlyArray<MoverPadGuideFixture>
): MoverPadGuides {
  const sources =
    fixtures.length > 0
      ? fixtures
      : [{ calibration: initMoverCalibration() }]

  const centerDmxs: number[] = []
  const rearDmxs: number[] = []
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

    centerDmxs.push(Number(pan.front))
    rearDmxs.push(Number(pan.back))
    leftDmxs.push(leftPanDmx(cal, bounds))
    rightDmxs.push(rightPanDmx(cal, bounds))
    panHomeXs.push(panNorm(pan.home, pan))
    panRangeDegs.push(clampPanRangeDeg(Number(pan.rangeDeg)))
    panMins.push(Number(pan.min))
    panMaxs.push(Number(pan.max))
    panCals.push(pan)

    frontDmxs.push(Number(tilt.forward))
    midDmxs.push(Number(tilt.home))
    rearTiltDmxs.push(rearTiltDmx(cal, source.mountOrientation))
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
    back: average(rearDmxs),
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
    home: average(midDmxs),
    rangeDeg: average(tiltRangeDegs),
    invert: tiltCals.some((t) => t.invert === true),
  }

  const panPrimaries = [
    { dmx: average(rearDmxs), label: 'Rear' },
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

  const tiltGuides: MoverPadTiltGuide[] = expandDmxWraps({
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
