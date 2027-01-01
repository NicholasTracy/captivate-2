import { timingSafeEqual } from 'crypto'
import type http from 'http'
import {
  MCP_CONTROL_LOCKOUT_MS,
  MCP_CONTROL_MAX_FAILED_ATTEMPTS,
} from '../../../shared/mcpControl'

export type AuthFailureState = {
  count: number
  lockedUntil: number
  updatedAt: number
}

export function clientAddress(req: http.IncomingMessage): string {
  const raw = req.socket.remoteAddress ?? 'unknown'
  return raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw
}

export function pinsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    if (a.length > 0) timingSafeEqual(a, a)
    return false
  }
  return timingSafeEqual(a, b)
}

export function extractPresentedPin(req: http.IncomingMessage): string {
  const headerPin = req.headers['x-captivate-pin']
  if (typeof headerPin === 'string' && headerPin.trim().length > 0) {
    return headerPin.trim()
  }
  const auth = req.headers.authorization
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i)
    if (match?.[1]) return match[1].trim()
  }
  return ''
}

export function originAllowed(origin: string | undefined): boolean {
  if (origin === undefined || origin.trim().length === 0) return true
  try {
    const url = new URL(origin)
    const host = url.hostname.toLowerCase()
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return false
  }
}

export function isAddressLocked(
  failures: Map<string, AuthFailureState>,
  address: string,
  now: number
): boolean {
  const state = failures.get(address)
  if (!state) return false
  if (state.lockedUntil > now) return true
  if (state.lockedUntil > 0) {
    state.count = 0
    state.lockedUntil = 0
  }
  return false
}

export function recordAuthFailure(
  failures: Map<string, AuthFailureState>,
  address: string,
  now: number
): boolean {
  pruneAuthFailures(failures, now)
  let state = failures.get(address)
  if (!state) {
    state = { count: 0, lockedUntil: 0, updatedAt: now }
    failures.set(address, state)
  } else if (state.lockedUntil > 0 && state.lockedUntil <= now) {
    state.count = 0
    state.lockedUntil = 0
  }
  state.count += 1
  state.updatedAt = now
  if (state.count >= MCP_CONTROL_MAX_FAILED_ATTEMPTS) {
    state.lockedUntil = now + MCP_CONTROL_LOCKOUT_MS
    return true
  }
  return false
}

function pruneAuthFailures(
  failures: Map<string, AuthFailureState>,
  now: number
): void {
  if (failures.size < 256) return
  for (const [address, state] of failures) {
    const lockExpired = state.lockedUntil > 0 && state.lockedUntil <= now
    const stale =
      state.lockedUntil === 0 && now - state.updatedAt > MCP_CONTROL_LOCKOUT_MS
    if (lockExpired || stale) failures.delete(address)
  }
}
