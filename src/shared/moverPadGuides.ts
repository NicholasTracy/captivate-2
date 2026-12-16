import {
  initMoverCalibration,
  type MoverBounds,
  type MoverCalibration,
  type Fixture,
} from './dmxFixtures'
import { mapAxisPhysicalDmxToNormalized } from './dmxUtil'
import { moverBoundsLookCalibrated } from './moverBoundsMath'

export type MoverPadPanGuide = { x: number; label: string }
export type MoverPadTiltGuide = { y: number; label: string }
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
  /** Front pan × Mid tilt intersection — soft center marker. */
  center: { x: number; y: number }
}

export type MoverPadGuideFixture = {
  calibration?: MoverCalibration
  bounds?: MoverBounds
  mountOrientation?: Fixture['moverMountOrientation']
}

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

/**
 * Map each fixture's mover calibration (and bound corners when set) into Free Aim
 * pad coordinates (same mapping as {@link mapNormalizedToAxisPhysicalDmx}).
 * Multiple fixtures → average each named guide.
 */
export function computeMoverPadGuides(
  fixtures: ReadonlyArray<MoverPadGuideFixture>
): MoverPadGuides {
  const sources =
    fixtures.length > 0
      ? fixtures
      : [{ calibration: initMoverCalibration() }]

  const frontXs: number[] = []
  const rearXs: number[] = []
  const leftXs: number[] = []
  const rightXs: number[] = []
  const frontYs: number[] = []
  const midYs: number[] = []
  const rearYs: number[] = []
  const diagA: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  const diagB: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

  for (const source of sources) {
    const cal = source.calibration ?? initMoverCalibration()
    const pan = cal.pan
    const tilt = cal.tilt
    const bounds = source.bounds

    frontXs.push(panNorm(pan.front, pan))
    rearXs.push(panNorm(pan.back, pan))
    leftXs.push(panNorm(leftPanDmx(cal, bounds), pan))
    rightXs.push(panNorm(rightPanDmx(cal, bounds), pan))

    frontYs.push(tiltNorm(tilt.forward, tilt))
    midYs.push(tiltNorm(tilt.home, tilt))
    rearYs.push(tiltNorm(rearTiltDmx(cal, source.mountOrientation), tilt))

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
      // Floor-map: top = stage-back. Pad y=0 is audience/front (bottom).
      diagA.push({ x1: tl.x, y1: tl.y, x2: br.x, y2: br.y })
      diagB.push({ x1: tr.x, y1: tr.y, x2: bl.x, y2: bl.y })
    }
  }

  const panGuides: MoverPadPanGuide[] = [
    { x: clamp01(average(rearXs)), label: 'Rear' },
    { x: clamp01(average(leftXs)), label: 'Left' },
    { x: clamp01(average(frontXs)), label: 'Front' },
    { x: clamp01(average(rightXs)), label: 'Right' },
  ]

  const tiltGuides: MoverPadTiltGuide[] = [
    { y: clamp01(average(frontYs)), label: 'Front' },
    { y: clamp01(average(midYs)), label: 'Mid' },
    { y: clamp01(average(rearYs)), label: 'Rear' },
  ]

  const frontX = panGuides.find((g) => g.label === 'Front')?.x ?? 0.5
  const midY = tiltGuides.find((g) => g.label === 'Mid')?.y ?? 0.5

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
    const leftX = panGuides.find((g) => g.label === 'Left')?.x ?? 0
    const rightX = panGuides.find((g) => g.label === 'Right')?.x ?? 1
    const frontY = tiltGuides.find((g) => g.label === 'Front')?.y ?? 0
    const rearY = tiltGuides.find((g) => g.label === 'Rear')?.y ?? 1
    diagonals = [
      { x1: leftX, y1: frontY, x2: rightX, y2: rearY },
      { x1: leftX, y1: rearY, x2: rightX, y2: frontY },
    ]
  }

  return {
    pan: panGuides,
    tilt: tiltGuides,
    diagonals,
    center: { x: frontX, y: midY },
  }
}
