export const SACN_PORT = 5568
export const SACN_DEFAULT_PRIORITY = 100
export const SACN_MIN_UNIVERSE = 1
export const SACN_MAX_UNIVERSE = 63999
export const SACN_PACKET_LENGTH = 638

export interface SacnUniverseRoute {
  /** When false, this Captivate universe is not sent over sACN. Default true. */
  enabled: boolean
  /** E1.31 universe number. Defaults to the Captivate universe number. */
  universe: number
  /** Unicast destination. Empty sends to the universe multicast address. */
  destination: string
}

export function clampSacnPriority(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return SACN_DEFAULT_PRIORITY
  return Math.min(200, Math.max(0, Math.round(n)))
}

export function clampSacnUniverse(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  const base = Number.isFinite(n) ? Math.round(n) : fallback
  return Math.min(SACN_MAX_UNIVERSE, Math.max(SACN_MIN_UNIVERSE, base))
}

export function defaultSacnRoute(captivateUniverse: number): SacnUniverseRoute {
  return {
    enabled: true,
    universe: clampSacnUniverse(captivateUniverse, 1),
    destination: '',
  }
}

export function normalizeSacnRoutes(
  routes: unknown,
  maxUniverse: number
): { [universe: number]: SacnUniverseRoute } {
  const normalized: { [universe: number]: SacnUniverseRoute } = {}
  if (routes === null || typeof routes !== 'object') {
    return normalized
  }
  for (const [key, raw] of Object.entries(routes as Record<string, unknown>)) {
    const parsed = Number(key)
    if (!Number.isFinite(parsed)) continue
    const universe = Math.min(Math.max(1, Math.round(parsed)), Math.max(1, maxUniverse))
    const source =
      raw !== null && typeof raw === 'object'
        ? (raw as Partial<SacnUniverseRoute>)
        : {}
    normalized[universe] = {
      enabled: source.enabled !== false,
      universe: clampSacnUniverse(source.universe, universe),
      destination:
        typeof source.destination === 'string' ? source.destination.trim() : '',
    }
  }
  return normalized
}

/** E1.31 multicast address for one sACN universe. */
export function sacnMulticastAddress(universe: number): string {
  const n = clampSacnUniverse(universe, 1)
  return `239.255.${(n >> 8) & 0xff}.${n & 0xff}`
}
