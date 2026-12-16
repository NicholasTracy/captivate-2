import type { Params } from './params'
import { paramDisplayName } from './params'
import {
  fixtureChannelLeafChannels,
  preferredSplitRangeLabel,
  type FixtureType,
  type NamedSplitLeafChannelType,
  type RangeMotionChannelType,
} from './dmxFixtures'

/** Split-wide optics kinds that can be scoped per fixture type. */
export const OPTICS_PARAM_KINDS = [
  'gobo',
  'prism',
  'focus',
  'rangeRotate',
  'rangeShake',
  'rangeMove',
] as const

export type OpticsParamKind = (typeof OPTICS_PARAM_KINDS)[number]

export const OPTICS_LEAF_BY_KIND: {
  [K in OpticsParamKind]: NamedSplitLeafChannelType
} = {
  gobo: 'goboMap',
  prism: 'prismMap',
  focus: 'focus',
  rangeRotate: 'rangeRotate',
  rangeShake: 'rangeShake',
  rangeMove: 'rangeMove',
}

const OPTICS_KIND_SET = new Set<string>(OPTICS_PARAM_KINDS)

/** `gobo` or `gobo@<fixtureTypeId>`. */
export function opticsParamKey(
  kind: OpticsParamKind,
  fixtureTypeId?: string | null
): string {
  const id = typeof fixtureTypeId === 'string' ? fixtureTypeId.trim() : ''
  if (id.length === 0) return kind
  return `${kind}@${id}`
}

export function parseOpticsParamKey(
  key: string
): { kind: OpticsParamKind; fixtureTypeId: string | null } | null {
  const at = key.indexOf('@')
  if (at <= 0) {
    if (!OPTICS_KIND_SET.has(key)) return null
    return { kind: key as OpticsParamKind, fixtureTypeId: null }
  }
  const kind = key.slice(0, at)
  if (!OPTICS_KIND_SET.has(kind)) return null
  const fixtureTypeId = key.slice(at + 1).trim()
  if (fixtureTypeId.length === 0) return null
  return { kind: kind as OpticsParamKind, fixtureTypeId }
}

export function isOpticsParamKind(value: string): value is OpticsParamKind {
  return OPTICS_KIND_SET.has(value)
}

/**
 * Scoped key first, then legacy split-wide kind.
 * Used by DMX resolve so old scenes keep working.
 */
export function resolveOpticsParam(
  params: Params,
  kind: OpticsParamKind,
  fixtureTypeId?: string | null
): number | undefined {
  const id = typeof fixtureTypeId === 'string' ? fixtureTypeId.trim() : ''
  if (id.length > 0) {
    const scoped = params[opticsParamKey(kind, id)]
    if (typeof scoped === 'number' && Number.isFinite(scoped)) {
      return scoped
    }
  }
  const legacy = params[kind]
  if (typeof legacy === 'number' && Number.isFinite(legacy)) {
    return legacy
  }
  return undefined
}

export function rangeMotionOpticsKind(
  type: RangeMotionChannelType
): OpticsParamKind {
  return type
}

export type SplitOpticsFixtureType = {
  id: string
  name: string
}

type DmxOpticsSource = {
  fixtureTypes: string[]
  fixtureTypesByID: { [id: string]: FixtureType | undefined }
  universe: Array<{
    type: string
    groups?: string[]
  }>
}

/**
 * Fixture types assigned to the split (via scene groups) that expose `leafType`.
 */
export function listSplitOpticsFixtureTypes(
  dmx: DmxOpticsSource,
  _splitGroups: { [group: string]: boolean | undefined },
  leafType: NamedSplitLeafChannelType,
  fixtureMatches: (args: {
    fixtureGroups: string[]
    fixtureTypeName: string | undefined
    isMover: boolean
  }) => boolean,
  isMoverFixtureType: (fixtureType: FixtureType) => boolean
): SplitOpticsFixtureType[] {
  const byId = new Map<string, SplitOpticsFixtureType>()
  for (const fixture of dmx.universe) {
    const fixtureType = dmx.fixtureTypesByID[fixture.type]
    if (fixtureType === undefined) continue
    const matches = fixtureMatches({
      fixtureGroups: fixture.groups ?? [],
      fixtureTypeName: fixtureType.name,
      isMover: isMoverFixtureType(fixtureType),
    })
    if (!matches) continue
    const hasLeaf = fixtureType.channels.some((channel) =>
      fixtureChannelLeafChannels(channel).some((leaf) => leaf.type === leafType)
    )
    if (!hasLeaf) continue
    if (byId.has(fixtureType.id)) continue
    const name =
      typeof fixtureType.name === 'string' && fixtureType.name.trim().length > 0
        ? fixtureType.name.trim()
        : fixtureType.id
    byId.set(fixtureType.id, { id: fixtureType.id, name })
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  )
}

export function opticsControlLabel(
  kind: OpticsParamKind,
  fixtureTypesByID: { [id: string]: FixtureType | undefined },
  fixtureTypeIds: readonly string[],
  fixtureTypeId: string | null | undefined,
  fixtureTypeName?: string
): string {
  const leaf = OPTICS_LEAF_BY_KIND[kind]
  const fallback = paramDisplayName(kind)
  const ids =
    fixtureTypeId !== undefined &&
    fixtureTypeId !== null &&
    fixtureTypeId.trim().length > 0
      ? [fixtureTypeId.trim()]
      : fixtureTypeIds
  const rangeLabel = preferredSplitRangeLabel(
    fixtureTypesByID,
    ids,
    leaf,
    fallback
  )
  if (
    fixtureTypeId !== undefined &&
    fixtureTypeId !== null &&
    fixtureTypeId.trim().length > 0 &&
    fixtureTypeName !== undefined &&
    fixtureTypeName.trim().length > 0 &&
    ids.length === 1
  ) {
    // Multi-type rows: keep range name when custom, else "Kind · Type".
    if (rangeLabel.toLowerCase() !== fallback.toLowerCase()) {
      return `${rangeLabel} · ${fixtureTypeName.trim()}`
    }
    return `${fallback} · ${fixtureTypeName.trim()}`
  }
  return rangeLabel
}
