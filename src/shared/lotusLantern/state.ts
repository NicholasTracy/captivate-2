import { nanoid } from 'nanoid'
import {
  isAllGroupName,
  normalizeFixtureGroupList,
  normalizeFixtureGroupName,
} from '../fixtureGroups'
import {
  evaluateSceneGroups,
  type SceneGroups,
} from '../sceneGroups'
import { LOTUS_LANTERN_PATTERNS } from './protocol'

/** Virtual fixture group for Lotus Lantern Bluetooth flow toys. */
export const LOTUS_LANTERN_GROUP_NAME = 'Lotus Lantern'

export interface LotusLanternToy {
  id: string
  /** Chromium / Web Bluetooth device id, persisted so reconnect can reuse permission. */
  deviceId: string
  name: string
  groups: string[]
}

export interface LotusLanternGroup {
  name: string
  /** When set, live output holds this pattern and still follows split brightness. */
  patternId: number | null
  patternSpeed: number
}

export interface LotusLanternState {
  toys: LotusLanternToy[]
  groups: LotusLanternGroup[]
}

export function initLotusLanternState(): LotusLanternState {
  return {
    toys: [],
    groups: [{ name: LOTUS_LANTERN_GROUP_NAME, patternId: null, patternSpeed: 50 }],
  }
}

export function defaultLotusLanternToyGroups(): string[] {
  return [LOTUS_LANTERN_GROUP_NAME]
}

/**
 * Extra group chosen on the Lotus Lantern page. Every toy stays in Lotus Lantern, so the
 * default group is skipped when a more specific assignment is present.
 */
export function lotusLanternToyAssignedGroup(
  groups: readonly string[]
): string {
  for (const group of groups) {
    const name = normalizeFixtureGroupName(group)
    if (name === null) continue
    if (name.toLowerCase() !== LOTUS_LANTERN_GROUP_NAME.toLowerCase()) {
      return name
    }
  }
  return LOTUS_LANTERN_GROUP_NAME
}

/** Groups stored after a Lotus Lantern page assignment. Default membership is kept. */
export function lotusLanternToyGroupsForAssignment(groupName: string): string[] {
  const name = normalizeFixtureGroupName(groupName) ?? LOTUS_LANTERN_GROUP_NAME
  if (name.toLowerCase() === LOTUS_LANTERN_GROUP_NAME.toLowerCase()) {
    return defaultLotusLanternToyGroups()
  }
  return [LOTUS_LANTERN_GROUP_NAME, name]
}

export function normalizeLotusLanternToyGroups(groups: unknown): string[] {
  const list = Array.isArray(groups)
    ? groups.filter((value): value is string => typeof value === 'string')
    : []
  const normalized = normalizeFixtureGroupList(list).filter(
    (name) => !isAllGroupName(name)
  )
  if (normalized.length === 0) {
    return defaultLotusLanternToyGroups()
  }
  if (
    !normalized.some(
      (name) => name.toLowerCase() === LOTUS_LANTERN_GROUP_NAME.toLowerCase()
    )
  ) {
    return [LOTUS_LANTERN_GROUP_NAME, ...normalized]
  }
  return normalized
}

function clampPatternId(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return null
  const id = Math.round(numeric)
  if (!LOTUS_LANTERN_PATTERNS.some((pattern) => pattern.id === id)) return null
  return id
}

function clampPatternSpeed(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return 50
  return Math.max(0, Math.min(100, Math.round(numeric)))
}

export function normalizeLotusLanternState(raw: unknown): LotusLanternState {
  const source =
    raw !== null && typeof raw === 'object'
      ? (raw as Partial<LotusLanternState>)
      : {}
  const toys: LotusLanternToy[] = []
  const seenToyIds = new Set<string>()
  const seenDeviceIds = new Set<string>()
  if (Array.isArray(source.toys)) {
    for (const entry of source.toys) {
      if (entry === null || typeof entry !== 'object') continue
      const toy = entry as Partial<LotusLanternToy>
      const deviceId =
        typeof toy.deviceId === 'string' ? toy.deviceId.trim() : ''
      if (deviceId.length === 0 || seenDeviceIds.has(deviceId)) continue
      const id =
        typeof toy.id === 'string' && toy.id.trim().length > 0
          ? toy.id.trim()
          : nanoid()
      if (seenToyIds.has(id)) continue
      seenToyIds.add(id)
      seenDeviceIds.add(deviceId)
      const name =
        typeof toy.name === 'string' && toy.name.trim().length > 0
          ? toy.name.trim()
          : 'Lotus Lantern toy'
      toys.push({
        id,
        deviceId,
        name,
        groups: normalizeLotusLanternToyGroups(toy.groups),
      })
    }
  }

  const groupsByKey = new Map<string, LotusLanternGroup>()
  const rememberGroup = (rawGroup: Partial<LotusLanternGroup> | string) => {
    const name =
      typeof rawGroup === 'string'
        ? normalizeFixtureGroupName(rawGroup)
        : normalizeFixtureGroupName(rawGroup.name ?? '')
    if (name === null || isAllGroupName(name)) return
    const key = name.toLowerCase()
    const existing = groupsByKey.get(key)
    const patternId =
      typeof rawGroup === 'string'
        ? existing?.patternId ?? null
        : clampPatternId(rawGroup.patternId) ?? existing?.patternId ?? null
    const patternSpeed =
      typeof rawGroup === 'string'
        ? existing?.patternSpeed ?? 50
        : clampPatternSpeed(rawGroup.patternSpeed ?? existing?.patternSpeed)
    groupsByKey.set(key, {
      name: existing?.name ?? name,
      patternId,
      patternSpeed,
    })
  }

  rememberGroup({
    name: LOTUS_LANTERN_GROUP_NAME,
    patternId: null,
    patternSpeed: 50,
  })
  if (Array.isArray(source.groups)) {
    for (const group of source.groups) {
      if (typeof group === 'string') rememberGroup(group)
      else if (group !== null && typeof group === 'object') rememberGroup(group)
    }
  }
  for (const toy of toys) {
    for (const group of toy.groups) rememberGroup(group)
  }

  return {
    toys,
    groups: Array.from(groupsByKey.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    ),
  }
}

export function lotusLanternGroupNames(state: LotusLanternState): string[] {
  const names = new Set<string>()
  names.add(LOTUS_LANTERN_GROUP_NAME)
  for (const group of state.groups) {
    const name = normalizeFixtureGroupName(group.name)
    if (name !== null) names.add(name)
  }
  for (const toy of state.toys) {
    for (const group of toy.groups) {
      const name = normalizeFixtureGroupName(group)
      if (name !== null) names.add(name)
    }
  }
  return Array.from(names).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  )
}

/**
 * Lotus toys match assigned groups only. Virtual All is ignored so stage /
 * location-mapped All splits do not drive these toys.
 */
export function lotusLanternToyMatchesSceneGroup(
  toyGroups: readonly string[],
  sceneGroup: string
): boolean {
  const normalizedSceneGroup = sceneGroup.trim()
  if (normalizedSceneGroup.length <= 0) return false
  if (isAllGroupName(normalizedSceneGroup)) return false
  const exact = normalizeFixtureGroupName(normalizedSceneGroup)
  if (exact === null) return false
  return toyGroups.some((group) => {
    const name = normalizeFixtureGroupName(group)
    return name !== null && name.toLowerCase() === exact.toLowerCase()
  })
}

export function lotusLanternToyMatchesSceneGroups(
  toyGroups: readonly string[],
  sceneGroups: SceneGroups
): boolean {
  if (!Object.values(sceneGroups).some((include) => include === true || include === false)) {
    // Empty split filters mean All for DMX/LED fixtures. Lotus toys stay off All.
    return false
  }
  return evaluateSceneGroups(sceneGroups, (group) =>
    lotusLanternToyMatchesSceneGroup(toyGroups, group)
  )
}

export function lotusLanternHasToys(state: LotusLanternState | undefined): boolean {
  return (state?.toys.length ?? 0) > 0
}

/**
 * Auto-created splits start as virtual All. A Lotus Lantern split that still
 * includes All would also drive every DMX fixture, so that pair is treated as
 * an unfinished dedication.
 */
export function lotusLanternAutoSplitNeedsDedication(
  groups: SceneGroups | undefined
): boolean {
  if (groups === undefined) return false
  const included = Object.entries(groups)
    .filter(([, includedGroup]) => includedGroup === true)
    .map(([name]) => name.trim())
    .filter((name) => name.length > 0)
  const hasLotus = included.some(
    (name) => name.toLowerCase() === LOTUS_LANTERN_GROUP_NAME.toLowerCase()
  )
  if (!hasLotus) return false
  const extras = included.filter(
    (name) =>
      name.toLowerCase() !== LOTUS_LANTERN_GROUP_NAME.toLowerCase() &&
      !isAllGroupName(name)
  )
  if (extras.length > 0) return false
  return included.some((name) => isAllGroupName(name))
}

export function createLotusLanternToy(input: {
  deviceId: string
  name: string
  groups?: string[]
}): LotusLanternToy {
  return {
    id: nanoid(),
    deviceId: input.deviceId.trim(),
    name: input.name.trim() || 'Lotus Lantern toy',
    groups: normalizeLotusLanternToyGroups(input.groups),
  }
}
