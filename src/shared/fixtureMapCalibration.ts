import {
  ChannelColorMap,
  ChannelGoboMap,
  ChannelPrismMap,
  DMX_MAX_VALUE,
  DMX_MIN_VALUE,
  FixtureChannel,
  GoboMapItem,
} from './dmxFixtures'

export type MapCalibrationOverride = {
  fixtureTypeId: string
  channelIndex: number
  dmxValue: number
}

function clampDmxValue(value: number, fallback: number = 0): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(DMX_MAX_VALUE, Math.max(DMX_MIN_VALUE, Math.round(value)))
}

export type MapSlotPreviewOptions = {
  /**
   * When true (nested split absolute band), the slot `max` is the absolute DMX
   * value to send — no midpoint / offset math between consecutive slots.
   */
  absoluteSlotValues?: boolean
  bandMax?: number
}

function clampIntoBand(
  value: number,
  bandMin: number,
  bandMax: number = DMX_MAX_VALUE
): number {
  const min = clampDmxValue(bandMin, DMX_MIN_VALUE)
  const max = clampDmxValue(Math.max(min, bandMax), DMX_MAX_VALUE)
  return Math.min(max, Math.max(min, clampDmxValue(value, min)))
}

export function getColorMapSlotPreviewDmxValue(
  colors: ChannelColorMap['colors'],
  activeColorIndex: number,
  bandMin: number = DMX_MIN_VALUE,
  options?: MapSlotPreviewOptions
): number {
  if (colors.length === 0) return clampDmxValue(bandMin, DMX_MIN_VALUE)

  if (options?.absoluteSlotValues === true) {
    const color = colors[activeColorIndex] ?? colors[0]
    return clampIntoBand(
      color?.max ?? bandMin,
      bandMin,
      options.bandMax ?? DMX_MAX_VALUE
    )
  }

  const floor = clampDmxValue(bandMin, DMX_MIN_VALUE)
  const sorted = colors
    .map((color, index) => ({
      index,
      max: clampDmxValue(color.max),
    }))
    .sort((left, right) => left.max - right.max)

  const sortedIndex = sorted.findIndex((entry) => entry.index === activeColorIndex)
  if (sortedIndex === -1) {
    return sorted[0]?.max ?? floor
  }

  const entry = sorted[sortedIndex]
  const previousMax = sortedIndex > 0 ? sorted[sortedIndex - 1].max : floor - 1
  const rangeMin = Math.min(DMX_MAX_VALUE, Math.max(floor, previousMax + 1))
  const rangeMax = Math.min(DMX_MAX_VALUE, Math.max(rangeMin, entry.max))

  if (rangeMin >= rangeMax) {
    return rangeMax
  }

  return Math.round((rangeMin + rangeMax) / 2)
}

export function getWheelMapSlotPreviewDmxValue(
  slots: GoboMapItem[],
  activeIndex: number,
  bandMin: number = DMX_MIN_VALUE,
  options?: MapSlotPreviewOptions
): number {
  if (slots.length === 0) return clampDmxValue(bandMin, DMX_MIN_VALUE)

  if (options?.absoluteSlotValues === true) {
    const slot = slots[activeIndex] ?? slots[0]
    return clampIntoBand(
      slot?.max ?? bandMin,
      bandMin,
      options.bandMax ?? DMX_MAX_VALUE
    )
  }

  const floor = clampDmxValue(bandMin, DMX_MIN_VALUE)
  const sorted = slots
    .map((slot, index) => ({
      index,
      max: clampDmxValue(slot.max),
    }))
    .sort((left, right) => left.max - right.max)

  const sortedIndex = sorted.findIndex((entry) => entry.index === activeIndex)
  if (sortedIndex === -1) {
    return sorted[0]?.max ?? floor
  }

  const entry = sorted[sortedIndex]
  const previousMax = sortedIndex > 0 ? sorted[sortedIndex - 1].max : floor - 1
  const rangeMin = Math.min(DMX_MAX_VALUE, Math.max(floor, previousMax + 1))
  const rangeMax = Math.min(DMX_MAX_VALUE, Math.max(rangeMin, entry.max))

  if (rangeMin >= rangeMax) {
    return rangeMax
  }

  return Math.round((rangeMin + rangeMax) / 2)
}

export function fixtureChannelHasColorMap(channel: FixtureChannel): boolean {
  if (channel.type === 'colorMap') return true
  if (channel.type === 'split') {
    return channel.ranges.some((range) => range.channel.type === 'colorMap')
  }
  return false
}

export function fixtureChannelHasGoboMap(channel: FixtureChannel): boolean {
  if (channel.type === 'goboMap') return true
  if (channel.type === 'split') {
    return channel.ranges.some((range) => range.channel.type === 'goboMap')
  }
  return false
}

export function fixtureChannelHasPrismMap(channel: FixtureChannel): boolean {
  if (channel.type === 'prismMap') return true
  if (channel.type === 'split') {
    return channel.ranges.some((range) => range.channel.type === 'prismMap')
  }
  return false
}

export function getFixtureMapCalibrationOverrideValue(
  fixtureTypeId: string | undefined,
  fixtureTypeChannels: FixtureChannel[] | undefined,
  channel: FixtureChannel,
  overrides: Array<{
    override: MapCalibrationOverride | null
    predicate: (channel: FixtureChannel) => boolean
  }>
): number | undefined {
  if (fixtureTypeId === undefined || fixtureTypeChannels === undefined) {
    return undefined
  }

  for (const { override, predicate } of overrides) {
    if (
      override === null ||
      override === undefined ||
      override.fixtureTypeId !== fixtureTypeId
    ) {
      continue
    }

    const expectedChannel = fixtureTypeChannels[override.channelIndex]
    if (expectedChannel === undefined || channel !== expectedChannel) {
      continue
    }
    if (!predicate(expectedChannel)) {
      continue
    }

    return clampDmxValue(override.dmxValue, DMX_MIN_VALUE)
  }

  return undefined
}

export function getGoboMapPreviewDmxValue(
  gobos: ChannelGoboMap['gobos'],
  activeIndex: number,
  bandMin: number = DMX_MIN_VALUE,
  options?: MapSlotPreviewOptions
): number {
  return getWheelMapSlotPreviewDmxValue(gobos, activeIndex, bandMin, options)
}

export function getPrismMapPreviewDmxValue(
  prisms: ChannelPrismMap['prisms'],
  activeIndex: number,
  bandMin: number = DMX_MIN_VALUE,
  options?: MapSlotPreviewOptions
): number {
  return getWheelMapSlotPreviewDmxValue(prisms, activeIndex, bandMin, options)
}
