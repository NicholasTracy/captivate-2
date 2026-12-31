/**
 * Lotus Lantern (宝莲灯) BLE protocol used by ELK / XSL / related LED toys.
 *
 * Public reverse-engineering notes (Rxflex/LotusLantern PROTOCOL.md,
 * Lotus-Lantern-HA const.py, ELK-BLEDOM community docs):
 * - GATT service 0xFFF0, write characteristic 0xFFF3
 * - 9-byte frames: 7E LEN CMD P1..P5 EF
 * - Brightness and effect speed are 0–100 on documented ELK-BLEDOM firmware
 * - Effect IDs are sent as (index | 0x80)
 *
 * Some clones use FFE0/FFE1 and LEN=00 frames. Captivate tries FFF0/FFF3
 * first, then FFE0/FFE1, and uses the official app frame layout.
 */

export const LOTUS_LANTERN_SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb'
export const LOTUS_LANTERN_WRITE_UUID = '0000fff3-0000-1000-8000-00805f9b34fb'
export const LOTUS_LANTERN_FALLBACK_SERVICE_UUID =
  '0000ffe0-0000-1000-8000-00805f9b34fb'
export const LOTUS_LANTERN_FALLBACK_WRITE_UUID =
  '0000ffe1-0000-1000-8000-00805f9b34fb'

export const LOTUS_LANTERN_HEADER = 0x7e
export const LOTUS_LANTERN_FOOTER = 0xef
export const LOTUS_LANTERN_MODE_FLAG = 0x80
export const LOTUS_LANTERN_BRIGHTNESS_MAX = 100
export const LOTUS_LANTERN_WRITE_GAP_MS = 50

export const LOTUS_LANTERN_ENCRYPTION_MARKER = 'ELK-*'

export const LOTUS_LANTERN_NAME_PREFIXES = [
  'ELK-',
  'ELK~',
  'ELK ',
  'LED LIGHT STRIP',
  'XSL-',
  'MELK',
  'CLK-',
  'LEDBLE',
  'BLEDDM',
  'BLEDOM',
  'BLEDOB',
  'LOTUS',
] as const

export interface LotusLanternPattern {
  id: number
  name: string
}

/** Documented ELK-BLEDOM / Lotus Lantern Style-tab effects (indices 0–21). */
export const LOTUS_LANTERN_PATTERNS: readonly LotusLanternPattern[] = [
  { id: 0, name: 'Jump Red/Green/Blue' },
  { id: 1, name: 'Jump Seven Color' },
  { id: 2, name: 'Crossfade Red/Green/Blue' },
  { id: 3, name: 'Crossfade Seven Color' },
  { id: 4, name: 'Crossfade Red' },
  { id: 5, name: 'Crossfade Green' },
  { id: 6, name: 'Crossfade Blue' },
  { id: 7, name: 'Crossfade Yellow' },
  { id: 8, name: 'Crossfade Cyan' },
  { id: 9, name: 'Crossfade Magenta' },
  { id: 10, name: 'Crossfade White' },
  { id: 11, name: 'Crossfade Red/Green' },
  { id: 12, name: 'Crossfade Red/Blue' },
  { id: 13, name: 'Crossfade Green/Blue' },
  { id: 14, name: 'Strobe Red' },
  { id: 15, name: 'Strobe Green' },
  { id: 16, name: 'Strobe Blue' },
  { id: 17, name: 'Strobe Yellow' },
  { id: 18, name: 'Strobe Cyan' },
  { id: 19, name: 'Strobe Magenta' },
  { id: 20, name: 'Strobe White' },
  { id: 21, name: 'Strobe Seven Color' },
]

const ENCRYPT_PRESET_KEY = [
  0x2a, 0x7f, 0xc1, 0x94, 0x33, 0xde, 0x45, 0xe0, 0x8b, 0x11, 0x5c, 0xa6, 0x09,
  0xf2, 0x7d, 0xb8,
]

function clampByte(value: number, lo = 0, hi = 255): number {
  if (!Number.isFinite(value)) return lo
  return Math.max(lo, Math.min(hi, Math.round(value)))
}

export function lotusLanternNameLooksSupported(name: string | null | undefined): boolean {
  const raw = typeof name === 'string' ? name.trim() : ''
  if (raw.length === 0) return false
  const upper = raw.toUpperCase()
  if (upper.includes('LOTUS') || upper.includes('LANTERN')) return true
  return LOTUS_LANTERN_NAME_PREFIXES.some((prefix) =>
    upper.startsWith(prefix.toUpperCase())
  )
}

export function lotusLanternNameNeedsEncryption(
  name: string | null | undefined
): boolean {
  return typeof name === 'string' && name.includes(LOTUS_LANTERN_ENCRYPTION_MARKER)
}

export function lotusLanternPatternById(
  id: number
): LotusLanternPattern | undefined {
  return LOTUS_LANTERN_PATTERNS.find((pattern) => pattern.id === id)
}

function frame(
  length: number,
  command: number,
  p1: number,
  p2: number,
  p3: number,
  p4: number,
  p5: number
): Uint8Array {
  return Uint8Array.from([
    LOTUS_LANTERN_HEADER,
    length,
    command,
    p1,
    p2,
    p3,
    p4,
    p5,
    LOTUS_LANTERN_FOOTER,
  ])
}

export function lotusLanternPowerFrame(on: boolean): Uint8Array {
  const state = on ? 0x01 : 0x00
  return frame(0x04, 0x04, state, 0x00, state, 0xff, 0x00)
}

export function lotusLanternColorFrame(
  red: number,
  green: number,
  blue: number
): Uint8Array {
  return frame(
    0x07,
    0x05,
    0x03,
    clampByte(red),
    clampByte(green),
    clampByte(blue),
    0x10
  )
}

export function lotusLanternBrightnessFrame(
  brightness: number,
  lightMode = 0xff
): Uint8Array {
  return frame(
    0x04,
    0x01,
    clampByte(brightness, 0, LOTUS_LANTERN_BRIGHTNESS_MAX),
    clampByte(lightMode),
    0xff,
    0xff,
    0x00
  )
}

export function lotusLanternPatternFrame(patternId: number): Uint8Array {
  const flagged = (clampByte(patternId, 0, 0x7f) & 0x7f) | LOTUS_LANTERN_MODE_FLAG
  return frame(0x05, 0x03, flagged, 0x03, 0xff, 0xff, 0x00)
}

export function lotusLanternPatternSpeedFrame(speed: number): Uint8Array {
  return frame(
    0x04,
    0x02,
    clampByte(speed, 0, LOTUS_LANTERN_BRIGHTNESS_MAX),
    0xff,
    0xff,
    0xff,
    0x00
  )
}

export function lotusLanternCommandNeedsEncryption(command: number): boolean {
  return command === 0x01 || command === 0x03 || command === 0x04
}

/**
 * ELK-* GATT write encryption from the decompiled Lotus Lantern app.
 * Applies only to commands 1, 3, and 4 when the advertised name contains `ELK-*`.
 */
export function encryptLotusLanternFrame(
  plaintext: Uint8Array,
  randomBytes: Uint8Array
): Uint8Array {
  if (plaintext.length !== 9) {
    throw new Error('Lotus Lantern frames must be 9 bytes before encryption')
  }
  if (randomBytes.length < 12) {
    throw new Error('Lotus Lantern encryption needs 12 random bytes')
  }
  const swapped = Uint8Array.from(plaintext)
  swapped[0] = 0xaa
  swapped[8] = 0x55
  const ciphertext = new Uint8Array(21)
  for (let i = 0; i < 9; i++) {
    const ks =
      ((randomBytes[i]! * 27) & 0xff) ^
      ((randomBytes[(i + 3) % 12]! + 55) & 0xff) ^
      ((randomBytes[(i + 7) % 12]! >> 2) & 0xff) ^
      ((i * 85) & 0xff)
    ciphertext[i] = swapped[i]! ^ ks
  }
  for (let i = 0; i < 12; i++) {
    ciphertext[9 + i] = randomBytes[i]! ^ ENCRYPT_PRESET_KEY[i % 16]!
  }
  return ciphertext
}

export function prepareLotusLanternWrite(
  plaintext: Uint8Array,
  deviceName: string | null | undefined,
  randomBytes?: Uint8Array
): Uint8Array {
  const command = plaintext[2] ?? 0
  if (
    !lotusLanternNameNeedsEncryption(deviceName) ||
    !lotusLanternCommandNeedsEncryption(command)
  ) {
    return plaintext
  }
  const rnd = randomBytes ?? randomLotusLanternBytes()
  return encryptLotusLanternFrame(plaintext, rnd)
}

export function randomLotusLanternBytes(): Uint8Array {
  const bytes = new Uint8Array(12)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
    return bytes
  }
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Math.floor(Math.random() * 256)
  }
  return bytes
}

export function lotusLanternFrameHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((value) => value.toString(16).padStart(2, '0'))
    .join(' ')
}
