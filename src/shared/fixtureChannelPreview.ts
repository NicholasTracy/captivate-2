import {
  ChannelGoboMap,
  ChannelPrismMap,
  DMX_MAX_VALUE,
  DMX_MIN_VALUE,
  FixtureChannel,
  LeafFixtureChannel,
} from './dmxFixtures'
import {
  getColorMapSlotPreviewDmxValue,
  getGoboMapPreviewDmxValue,
  getPrismMapPreviewDmxValue,
} from './fixtureMapCalibration'

export type FixtureChannelPreviewOverride = {
  fixtureTypeId: string
  channelIndex: number
  dmxValue: number
}

function clampDmxValue(value: number, fallback: number = DMX_MIN_VALUE): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(DMX_MAX_VALUE, Math.max(DMX_MIN_VALUE, Math.round(value)))
}

function midpoint(min: number, max: number): number {
  const low = clampDmxValue(min)
  const high = clampDmxValue(max)
  return clampDmxValue(Math.round((low + high) / 2))
}

function previewForMapSlot(
  slots: ChannelGoboMap['gobos'] | ChannelPrismMap['prisms'],
  index: number,
  kind: 'gobo' | 'prism'
): number {
  if (slots.length === 0) return DMX_MIN_VALUE
  const safeIndex = Math.max(0, Math.min(index, slots.length - 1))
  return kind === 'gobo'
    ? getGoboMapPreviewDmxValue(slots, safeIndex)
    : getPrismMapPreviewDmxValue(slots, safeIndex)
}

export function defaultFixtureChannelPreviewValue(
  channel: FixtureChannel
): number {
  switch (channel.type) {
    case 'master':
      return clampDmxValue(channel.max)
    case 'color':
      return DMX_MAX_VALUE
    case 'strobe':
      return clampDmxValue(channel.default_solid)
    case 'fxtrTrigger':
      return clampDmxValue(channel.on)
    case 'fxtrLevel':
      return clampDmxValue(channel.default)
    case 'axis':
      return midpoint(channel.min, channel.max)
    case 'custom':
      return clampDmxValue(channel.default)
    case 'focus':
      return clampDmxValue(channel.default)
    case 'colorMap':
      return channel.colors.length === 0
        ? DMX_MIN_VALUE
        : getColorMapSlotPreviewDmxValue(channel.colors, 0)
    case 'goboMap':
      return previewForMapSlot(channel.gobos, channel.defaultIndex, 'gobo')
    case 'prismMap':
      return previewForMapSlot(channel.prisms, channel.defaultIndex, 'prism')
    case 'rangeRotate':
    case 'rangeShake':
    case 'rangeMove':
      return clampDmxValue(channel.default)
    case 'split': {
      const range = channel.ranges[0]
      if (range === undefined) return DMX_MIN_VALUE
      return midpoint(range.min, range.max)
    }
    default:
      return DMX_MIN_VALUE
  }
}

function changedColorMapIndex(
  previous: Extract<LeafFixtureChannel, { type: 'colorMap' }>,
  next: Extract<LeafFixtureChannel, { type: 'colorMap' }>
): number | null {
  const length = Math.max(previous.colors.length, next.colors.length)
  for (let index = 0; index < length; index++) {
    const before = previous.colors[index]
    const after = next.colors[index]
    if (after === undefined) continue
    if (
      before === undefined ||
      before.max !== after.max ||
      before.hue !== after.hue ||
      before.saturation !== after.saturation ||
      before.kind !== after.kind
    ) {
      return Math.min(index, next.colors.length - 1)
    }
  }
  if (previous.colors.length !== next.colors.length && next.colors.length > 0) {
    return next.colors.length - 1
  }
  return null
}

function changedWheelIndex(
  previous: { name: string; max: number }[],
  next: { name: string; max: number }[]
): number | null {
  const length = Math.max(previous.length, next.length)
  for (let index = 0; index < length; index++) {
    const before = previous[index]
    const after = next[index]
    if (after === undefined) continue
    if (
      before === undefined ||
      before.max !== after.max ||
      before.name !== after.name
    ) {
      return Math.min(index, next.length - 1)
    }
  }
  if (previous.length !== next.length && next.length > 0) {
    return next.length - 1
  }
  return null
}

function previewForLeafChange(
  previous: LeafFixtureChannel,
  next: LeafFixtureChannel
): number | null {
  if (previous.type !== next.type) {
    return defaultFixtureChannelPreviewValue(next)
  }

  switch (next.type) {
    case 'master': {
      if (previous.type !== 'master') return null
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      if (previous.isOnOff !== next.isOnOff) {
        return clampDmxValue(next.isOnOff ? next.max : next.min)
      }
      return null
    }
    case 'color':
      return DMX_MAX_VALUE
    case 'strobe': {
      if (previous.type !== 'strobe') return null
      if (previous.default_solid !== next.default_solid) {
        return clampDmxValue(next.default_solid)
      }
      if (previous.default_strobe !== next.default_strobe) {
        return clampDmxValue(next.default_strobe)
      }
      return null
    }
    case 'fxtrTrigger': {
      if (previous.type !== 'fxtrTrigger') return null
      if (previous.off !== next.off) return clampDmxValue(next.off)
      if (previous.on !== next.on) return clampDmxValue(next.on)
      return null
    }
    case 'fxtrLevel': {
      if (previous.type !== 'fxtrLevel') return null
      if (previous.default !== next.default) return clampDmxValue(next.default)
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      return null
    }
    case 'axis': {
      if (previous.type !== 'axis') return null
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      if (
        previous.dir !== next.dir ||
        previous.isFine !== next.isFine
      ) {
        return midpoint(next.min, next.max)
      }
      return null
    }
    case 'custom': {
      if (previous.type !== 'custom') return null
      if (previous.default !== next.default) return clampDmxValue(next.default)
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      if (previous.isControllable !== next.isControllable) {
        return clampDmxValue(next.default)
      }
      return null
    }
    case 'focus': {
      if (previous.type !== 'focus') return null
      if (previous.default !== next.default) return clampDmxValue(next.default)
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      return null
    }
    case 'colorMap': {
      if (previous.type !== 'colorMap') return null
      const index = changedColorMapIndex(previous, next)
      if (index === null || next.colors.length === 0) return null
      return getColorMapSlotPreviewDmxValue(next.colors, index)
    }
    case 'goboMap': {
      if (previous.type !== 'goboMap') return null
      if (previous.defaultIndex !== next.defaultIndex) {
        return previewForMapSlot(next.gobos, next.defaultIndex, 'gobo')
      }
      const index = changedWheelIndex(previous.gobos, next.gobos)
      if (index === null) return null
      return previewForMapSlot(next.gobos, index, 'gobo')
    }
    case 'prismMap': {
      if (previous.type !== 'prismMap') return null
      if (previous.defaultIndex !== next.defaultIndex) {
        return previewForMapSlot(next.prisms, next.defaultIndex, 'prism')
      }
      const index = changedWheelIndex(previous.prisms, next.prisms)
      if (index === null) return null
      return previewForMapSlot(next.prisms, index, 'prism')
    }
    case 'rangeRotate':
    case 'rangeShake':
    case 'rangeMove': {
      if (previous.type !== next.type) return null
      if (previous.default !== next.default) return clampDmxValue(next.default)
      if (previous.min !== next.min) return clampDmxValue(next.min)
      if (previous.max !== next.max) return clampDmxValue(next.max)
      if (previous.stop !== next.stop) {
        return clampDmxValue(
          next.stop === null ? next.min : (next.stop as number)
        )
      }
      return null
    }
    default:
      return null
  }
}

/**
 * Choose the DMX value that shows the effect of the latest channel edit.
 * Range start and stop edits output that endpoint. Wheel range edits output
 * a value inside the edited slot so the mapped color, gobo, or prism is visible.
 */
export function previewValueForChannelChange(
  previous: FixtureChannel | null,
  next: FixtureChannel,
  fallback: number
): number {
  if (previous === null || previous.type !== next.type) {
    return defaultFixtureChannelPreviewValue(next)
  }

  if (next.type !== 'split') {
    if (previous.type === 'split') {
      return defaultFixtureChannelPreviewValue(next)
    }
    const leafValue = previewForLeafChange(previous, next)
    return leafValue === null ? clampDmxValue(fallback) : leafValue
  }

  if (previous.type !== 'split') {
    return defaultFixtureChannelPreviewValue(next)
  }

  if (next.ranges.length > previous.ranges.length) {
    const added = next.ranges[next.ranges.length - 1]
    return added === undefined
      ? clampDmxValue(fallback)
      : midpoint(added.min, added.max)
  }

  const count = Math.min(previous.ranges.length, next.ranges.length)
  for (let index = 0; index < count; index++) {
    const before = previous.ranges[index]
    const after = next.ranges[index]
    if (before === undefined || after === undefined) continue
    if (before.min !== after.min) return clampDmxValue(after.min)
    if (before.max !== after.max) return clampDmxValue(after.max)
    if (before.channel.type !== after.channel.type) {
      return midpoint(after.min, after.max)
    }
    const nested = previewForLeafChange(before.channel, after.channel)
    if (nested !== null) return nested
  }

  return clampDmxValue(fallback)
}

export function normalizeFixtureChannelPreviewOverride(
  raw: unknown
): FixtureChannelPreviewOverride | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') {
    return null
  }
  const source = raw as {
    fixtureTypeId?: unknown
    channelIndex?: unknown
    dmxValue?: unknown
  }
  if (
    typeof source.fixtureTypeId !== 'string' ||
    source.fixtureTypeId.length === 0 ||
    !Number.isFinite(Number(source.channelIndex)) ||
    !Number.isFinite(Number(source.dmxValue))
  ) {
    return null
  }
  return {
    fixtureTypeId: source.fixtureTypeId,
    channelIndex: Math.max(0, Math.round(Number(source.channelIndex))),
    dmxValue: clampDmxValue(Number(source.dmxValue)),
  }
}
