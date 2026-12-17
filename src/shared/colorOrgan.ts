import { clampNormalized, lerp } from '../math/util'
import type { AudioEngineMetrics } from './audioEngine'
import type { Params } from './params'
import { getParam } from './params'

export const COLOR_ORGAN_MIN_BANDS = 2
export const COLOR_ORGAN_MAX_BANDS = 8

export const DEFAULT_COLOR_ORGAN_COLORS = [
  '#ff2d2d',
  '#ff8a1f',
  '#f2e14a',
  '#3dcc62',
  '#2f7dff',
  '#b44cff',
  '#ff4fbf',
  '#4ce0d2',
]

/** How the spectrum is assigned across fixtures or LED pixels. */
export type ColorOrganFixtureLayout =
  | 'left-to-right'
  | 'right-to-left'
  | 'center-out'
  | 'front-to-back'
  | 'back-to-front'

/** Always available (XY). */
export const COLOR_ORGAN_FIXTURE_LAYOUTS_XY: ColorOrganFixtureLayout[] = [
  'left-to-right',
  'right-to-left',
  'center-out',
]

/** Extra maps when Enable Z Depth is on (fixture window.z). */
export const COLOR_ORGAN_FIXTURE_LAYOUTS_Z: ColorOrganFixtureLayout[] = [
  'front-to-back',
  'back-to-front',
]

export const COLOR_ORGAN_FIXTURE_LAYOUTS: ColorOrganFixtureLayout[] = [
  ...COLOR_ORGAN_FIXTURE_LAYOUTS_XY,
  ...COLOR_ORGAN_FIXTURE_LAYOUTS_Z,
]

export function colorOrganFixtureLayoutsForDepth(
  zDepthEnabled: boolean
): ColorOrganFixtureLayout[] {
  return zDepthEnabled
    ? COLOR_ORGAN_FIXTURE_LAYOUTS
    : COLOR_ORGAN_FIXTURE_LAYOUTS_XY
}

export function colorOrganFixtureLayoutUsesZ(
  layout: ColorOrganFixtureLayout
): boolean {
  return layout === 'front-to-back' || layout === 'back-to-front'
}

export function colorOrganFixtureLayoutLabel(
  layout: ColorOrganFixtureLayout
): string {
  switch (layout) {
    case 'right-to-left':
      return 'Right → Left'
    case 'center-out':
      return 'Center Out'
    case 'front-to-back':
      return 'Front → Back'
    case 'back-to-front':
      return 'Back → Front'
    case 'left-to-right':
    default:
      return 'Left → Right'
  }
}

export interface ColorOrganOptions {
  /** Assigned band colors, one per spectrum band. */
  colors: string[]
  /** How far spectrum energy moves each color band, 0..1. */
  positionShift: number
  /**
   * Peak hold / release for band levels, 0..1.
   * 0 = follow the spectrum instantly; 1 = peaks hang for several beats.
   */
  decay: number
  /**
   * Fixture / LED mapping across the spectrum.
   * left-to-right: low→high left to right (default).
   * right-to-left: horizontal flip.
   * center-out: spectrum starts at center and runs outward on both sides.
   * front-to-back / back-to-front: along fixture Z (Enable Z Depth); front =
   * toward stage on the XZ map.
   */
  fixtureLayout: ColorOrganFixtureLayout
}

export interface ColorOrganBandState {
  color: string
  hue: number
  saturation: number
  brightness: number
  position: number
  level: number
}

export interface ColorOrganState {
  bands: ColorOrganBandState[]
  /** Signal-driven rotation of which fixtures receive each color band. */
  offset?: number
}

export function initColorOrganOptions(): ColorOrganOptions {
  return {
    colors: DEFAULT_COLOR_ORGAN_COLORS.slice(0, 6),
    positionShift: 0.65,
    decay: 0.45,
    fixtureLayout: 'left-to-right',
  }
}

/** Peak-hold release: snap up with the signal, fall at a decay-controlled rate. */
export function applyColorOrganPeakDecay(
  held: number,
  instant: number,
  dtBeats: number,
  decay: number
): number {
  const safeInstant = clamp01(instant)
  const safeHeld = clamp01(held)
  if (safeInstant >= safeHeld) return safeInstant
  const amount = clamp01(decay)
  if (amount <= 0.001) return safeInstant
  const tauBeats = 0.06 + amount * 3.5
  const safeDt = Math.max(0, Number.isFinite(dtBeats) ? dtBeats : 0)
  if (safeDt <= 0 || !(tauBeats > 0)) return safeHeld
  return clamp01(safeHeld * Math.exp(-safeDt / tauBeats))
}

/**
 * Stretch fixture positions so the active bank spans 0..1.
 * Needed when windows sit in a mid-stage cluster — absolute x/y would
 * otherwise crush flip/center-out into a tiny slice of the spectrum.
 */
export function spanNormalizeColorOrganPositions(
  positions: number[]
): number[] {
  if (positions.length === 0) return []
  if (positions.length === 1) return [0.5]
  let min = positions[0]!
  let max = positions[0]!
  for (let i = 1; i < positions.length; i++) {
    const value = positions[i]!
    if (value < min) min = value
    if (value > max) max = value
  }
  const span = max - min
  if (!(span > 1e-9)) {
    return positions.map(() => 0.5)
  }
  return positions.map((value) => clamp01((value - min) / span))
}

/** Map a 0..1 fixture/LED position through the selected layout. */
export function mapColorOrganFixturePosition(
  position: number,
  layout: ColorOrganFixtureLayout = 'left-to-right'
): number {
  const p = clamp01(position)
  if (layout === 'right-to-left' || layout === 'back-to-front') {
    return 1 - p
  }
  if (layout === 'center-out') {
    // Distance from bank center → spectrum. Pair with
    // spanNormalizeColorOrganPositions for DMX fixture banks.
    return clamp01(Math.abs(p - 0.5) * 2)
  }
  // left-to-right and front-to-back: identity on the axis position fed in.
  return p
}

/** Span-normalize a fixture bank, then apply the layout map to each. */
export function mapColorOrganFixturePositions(
  positions: number[],
  layout: ColorOrganFixtureLayout = 'left-to-right'
): number[] {
  return spanNormalizeColorOrganPositions(positions).map((position) =>
    mapColorOrganFixturePosition(position, layout)
  )
}

export function normalizeColorOrganFixtureLayout(
  value: unknown
): ColorOrganFixtureLayout {
  if (
    value === 'left-to-right' ||
    value === 'right-to-left' ||
    value === 'center-out' ||
    value === 'front-to-back' ||
    value === 'back-to-front'
  ) {
    return value
  }
  return 'left-to-right'
}

/**
 * Fixture bank axis for Color Organ maps.
 * XY layouts use X (or Y when chase slot axis is vertical).
 * Front/Back use window.z (high z = toward stage / front on XZ map → inverted
 * so front maps to spectrum 0 before layout flip).
 */
export function colorOrganFixtureBankPosition(
  window:
    | { x?: { pos?: number }; y?: { pos?: number }; z?: { pos?: number } }
    | undefined,
  layout: ColorOrganFixtureLayout,
  options: { mappedSlotAxis?: 'horizontal' | 'vertical' } = {}
): number {
  if (colorOrganFixtureLayoutUsesZ(layout)) {
    const z = Number(window?.z?.pos)
    const zPos = Number.isFinite(z) ? z : 0.5
    return clamp01(1 - zPos)
  }
  const x = Number(window?.x?.pos)
  const y = Number(window?.y?.pos)
  const xPos = Number.isFinite(x) ? x : 0.5
  const yPos = Number.isFinite(y) ? y : 0.5
  return options.mappedSlotAxis === 'vertical' ? clamp01(1 - yPos) : clamp01(xPos)
}

export function initColorOrganState(): ColorOrganState {
  return { bands: [] }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function normalizeColorOrganHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  const short = /^#([0-9a-fA-F]{3})$/.exec(trimmed)
  if (short) {
    const [r, g, b] = short[1].split('')
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  return fallback
}

export function normalizeColorOrganOptions(
  options: Partial<ColorOrganOptions> | ColorOrganOptions | undefined
): ColorOrganOptions {
  const defaults = initColorOrganOptions()
  const source = options ?? {}
  const rawColors = Array.isArray(source.colors) ? source.colors : defaults.colors
  const count = Math.max(
    COLOR_ORGAN_MIN_BANDS,
    Math.min(COLOR_ORGAN_MAX_BANDS, rawColors.length || defaults.colors.length)
  )
  const colors = Array.from({ length: count }, (_, index) =>
    normalizeColorOrganHex(
      rawColors[index],
      defaults.colors[index] ?? DEFAULT_COLOR_ORGAN_COLORS[index] ?? '#ffffff'
    )
  )
  const positionShift = Number(source.positionShift)
  const decay = Number((source as Partial<ColorOrganOptions>).decay)
  return {
    colors,
    positionShift: Number.isFinite(positionShift)
      ? clampNormalized(positionShift)
      : defaults.positionShift,
    // Legacy hueShift on this control is ignored; missing decay uses the default.
    decay: Number.isFinite(decay) ? clampNormalized(decay) : defaults.decay,
    fixtureLayout: normalizeColorOrganFixtureLayout(
      (source as Partial<ColorOrganOptions>).fixtureLayout
    ),
  }
}

export function hexToHsv(hex: string): {
  hue: number
  saturation: number
  value: number
} {
  const normalized = normalizeColorOrganHex(hex, '#ffffff')
  const r = parseInt(normalized.slice(1, 3), 16) / 255
  const g = parseInt(normalized.slice(3, 5), 16) / 255
  const b = parseInt(normalized.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let hue = 0
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue /= 6
    if (hue < 0) hue += 1
  }
  return {
    hue,
    saturation: max <= 0 ? 0 : delta / max,
    value: max,
  }
}

function shortestHueDelta(from: number, to: number): number {
  let delta = to - from
  if (delta > 0.5) delta -= 1
  if (delta < -0.5) delta += 1
  return delta
}

function wrapHue(value: number): number {
  const wrapped = value % 1
  return wrapped < 0 ? wrapped + 1 : wrapped
}

/**
 * Rotate a 0..1 fixture sample position by Color Organ offset.
 * Exact 1.0 stays at the right-hand end of the spectrum (unlike hue wrap).
 */
function wrapSpectrumPosition(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value === 1) return 1
  return wrapHue(value)
}

function spectrumRange(nyquistHz: number): { minHz: number; maxHz: number; nyquist: number } {
  const nyquist = Number.isFinite(nyquistHz) && nyquistHz > 0 ? nyquistHz : 24000
  const minHz = 40
  const maxHz = Math.max(minHz + 40, Math.min(12000, nyquist))
  return { minHz, maxHz, nyquist }
}

function bandCenterHz(index: number, count: number, nyquistHz: number): number {
  const { minHz, maxHz } = spectrumRange(nyquistHz)
  const lowHz = minHz * Math.pow(maxHz / minHz, index / count)
  const highHz = minHz * Math.pow(maxHz / minHz, (index + 1) / count)
  return Math.sqrt(lowHz * highHz)
}

function spectrumBandLevel(
  spectrum: number[],
  nyquistHz: number,
  index: number,
  count: number
): number {
  if (spectrum.length === 0 || count <= 0) return 0
  const { minHz, maxHz, nyquist } = spectrumRange(nyquistHz)
  const lowHz = minHz * Math.pow(maxHz / minHz, index / count)
  const highHz = minHz * Math.pow(maxHz / minHz, (index + 1) / count)
  const binHz = nyquist / Math.max(1, spectrum.length - 1)
  const start = Math.max(0, Math.min(spectrum.length - 1, Math.floor(lowHz / binHz)))
  const end = Math.max(start, Math.min(spectrum.length - 1, Math.ceil(highHz / binHz)))
  let sum = 0
  let peak = 0
  let samples = 0
  for (let i = start; i <= end; i++) {
    const value = clamp01(Number(spectrum[i]) || 0)
    sum += value
    if (value > peak) peak = value
    samples++
  }
  if (samples <= 0) return 0
  return clamp01(Math.max(sum / samples, peak * 0.7))
}

/** Turn the current spectrum into colored bands with position, hue, and brightness. */
export function computeColorOrganState(
  options: ColorOrganOptions | undefined,
  audio: Pick<AudioEngineMetrics, 'enabled' | 'spectrum' | 'nyquistHz'> | undefined,
  prevState?: ColorOrganState,
  dtBeats: number = 0
): ColorOrganState {
  const normalized = normalizeColorOrganOptions(options)
  const count = normalized.colors.length
  const spectrum =
    audio?.enabled === true && Array.isArray(audio.spectrum) ? audio.spectrum : []
  const nyquistHz = audio?.nyquistHz ?? 24000
  const rawLevels = normalized.colors.map((_, index) =>
    spectrumBandLevel(spectrum, nyquistHz, index, count)
  )
  // Compare each band with the current spectrum median so a steady low-end
  // floor does not keep that end in front. The band that rises above the
  // rest of the signal becomes the active band, including a quieter high band.
  const peakRaw = rawLevels.reduce((peak, level) => Math.max(peak, level), 0)
  const sorted = rawLevels.slice().sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0
  const activity = rawLevels.map((level, index) => {
    const above = Math.max(0, level - median * 0.82)
    const centerHz = bandCenterHz(index, count, nyquistHz)
    return above * Math.pow(centerHz / 40, 0.18)
  })
  const peakActivity = activity.reduce((peak, level) => Math.max(peak, level), 0)
  const presence = clamp01(peakRaw * 1.45)
  const instantLevels = rawLevels.map((level, index) => {
    if (peakRaw <= 0.0001) return 0
    const share = level / peakRaw
    if (peakActivity <= 0.0001) return clamp01(share * presence)
    const relative = (activity[index] ?? 0) / peakActivity
    return clamp01((relative * 0.8 + share * 0.2) * presence)
  })
  const prevBands = prevState?.bands ?? []
  const levels = instantLevels.map((level, index) =>
    applyColorOrganPeakDecay(
      prevBands[index]?.brightness ?? 0,
      level,
      dtBeats,
      normalized.decay
    )
  )
  const mean =
    levels.reduce((sum, level) => sum + level, 0) / Math.max(1, levels.length)
  let weightSum = 0
  let indexSum = 0
  for (let index = 0; index < count; index++) {
    const level = levels[index] ?? 0
    weightSum += level
    indexSum += level * index
  }
  const centroid = weightSum > 0.0001 ? indexSum / weightSum : 0
  const rotation =
    weightSum > 0.0001 ? Math.round(centroid) % Math.max(1, count) : 0
  const offset =
    weightSum > 0.0001
      ? wrapHue((centroid / Math.max(1, count)) * (0.35 + normalized.positionShift * 0.65))
      : 0

  const bands = normalized.colors.map((_, index) => {
    const color = normalized.colors[(index + rotation) % count] ?? '#ffffff'
    const hsv = hexToHsv(color)
    const level = levels[index] ?? 0
    const prev = levels[(index - 1 + count) % count] ?? 0
    const next = levels[(index + 1) % count] ?? 0
    const base = (index + 0.5) / count
    const shift =
      ((level - mean) * 0.7 + (level - (prev + next) * 0.5) * 0.3) *
      normalized.positionShift *
      0.42
    return {
      color,
      hue: hsv.hue,
      saturation: hsv.saturation,
      brightness: level,
      position: clamp01(base + shift),
      level: rawLevels[index] ?? 0,
    }
  })

  return { bands, offset }
}

export function sampleColorOrganAt(
  state: ColorOrganState | undefined,
  position: number
): ColorOrganBandState | null {
  const bands = state?.bands ?? []
  if (bands.length === 0) return null
  const p = clamp01(position)
  let best = bands[0]!
  let bestDistance = Math.abs(best.position - p)
  for (let i = 1; i < bands.length; i++) {
    const band = bands[i]!
    const distance = Math.abs(band.position - p)
    if (distance < bestDistance) {
      best = band
      bestDistance = distance
    }
  }

  let neighbor = best
  let neighborDistance = Number.POSITIVE_INFINITY
  for (const band of bands) {
    if (band === best) continue
    const distance = Math.abs(band.position - p)
    if (distance < neighborDistance) {
      neighbor = band
      neighborDistance = distance
    }
  }

  const span = Math.max(0.0001, bestDistance + neighborDistance)
  const towardNeighbor = clamp01(bestDistance / span)
  return {
    ...best,
    hue: wrapHue(best.hue + shortestHueDelta(best.hue, neighbor.hue) * towardNeighbor),
    saturation: lerp(best.saturation, neighbor.saturation, towardNeighbor),
    brightness: best.brightness,
    position: best.position,
  }
}

/**
 * Mix Color Organ over split HSB: organ drives hue only.
 * HSB pad hue is the base; organ lerps hue on top. Saturation and brightness
 * from the pad stay as-is (applied on top of the organ hue result).
 */
export function applyColorOrganToParams(
  params: Params,
  state: ColorOrganState | undefined,
  position: number,
  layout: ColorOrganFixtureLayout = 'left-to-right'
): Params {
  const mix = getParam(params, 'colorOrgan')
  if (!(mix > 0)) return params
  const sample = sampleColorOrganAt(
    state,
    wrapSpectrumPosition(
      mapColorOrganFixturePosition(position, layout) + (state?.offset ?? 0)
    )
  )
  if (sample === null) return params
  const baseHue = getParam(params, 'hue')
  return {
    ...params,
    hue: wrapHue(baseHue + shortestHueDelta(baseHue, sample.hue) * mix),
  }
}

function rgbToHsv(red: number, green: number, blue: number): {
  hue: number
  saturation: number
  value: number
} {
  const r = clamp01(red)
  const g = clamp01(green)
  const b = clamp01(blue)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let hue = 0
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue /= 6
    if (hue < 0) hue += 1
  }
  return {
    hue,
    saturation: max <= 0 ? 0 : delta / max,
    value: max,
  }
}

/**
 * LED/WLED path: same stack as params — organ mixes hue over the existing
 * color; keep that color's saturation and brightness.
 */
export function applyColorOrganToColors<
  T extends { red: number; green: number; blue: number },
>(
  colors: T[],
  state: ColorOrganState | undefined,
  mix: number,
  layout: ColorOrganFixtureLayout = 'left-to-right'
): T[] {
  if (!(mix > 0) || colors.length === 0 || (state?.bands.length ?? 0) === 0) {
    return colors
  }
  return colors.map((color, index) => {
    const position = colors.length <= 1 ? 0.5 : index / (colors.length - 1)
    const sample = sampleColorOrganAt(
      state,
      wrapSpectrumPosition(
        mapColorOrganFixturePosition(position, layout) + (state?.offset ?? 0)
      )
    )
    if (sample === null) return color
    const base = rgbToHsv(color.red, color.green, color.blue)
    const mixedHue = wrapHue(
      base.hue + shortestHueDelta(base.hue, sample.hue) * mix
    )
    const rgb = hsvToRgb(mixedHue, base.saturation, base.value)
    return {
      ...color,
      red: rgb.red,
      green: rgb.green,
      blue: rgb.blue,
    }
  })
}

export function hsvToRgb(
  hue: number,
  saturation: number,
  value: number
): { red: number; green: number; blue: number } {
  const h = wrapHue(hue) * 6
  const s = clamp01(saturation)
  const v = clamp01(value)
  const c = v * s
  const x = c * (1 - Math.abs((h % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (h < 1) {
    r = c
    g = x
  } else if (h < 2) {
    r = x
    g = c
  } else if (h < 3) {
    g = c
    b = x
  } else if (h < 4) {
    g = x
    b = c
  } else if (h < 5) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  return { red: r + m, green: g + m, blue: b + m }
}

export function colorOrganStateEqual(
  a: ColorOrganState | undefined,
  b: ColorOrganState | undefined
): boolean {
  if (a === b) return true
  if (!a || !b) return !a && !b
  if ((a.offset ?? 0) !== (b.offset ?? 0)) return false
  if (a.bands.length !== b.bands.length) return false
  for (let i = 0; i < a.bands.length; i++) {
    const prev = a.bands[i]
    const next = b.bands[i]
    if (
      prev.color !== next.color ||
      prev.hue !== next.hue ||
      prev.saturation !== next.saturation ||
      prev.brightness !== next.brightness ||
      prev.position !== next.position ||
      prev.level !== next.level
    ) {
      return false
    }
  }
  return true
}
