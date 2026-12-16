/**
 * Host-timed Open DMX (FTDI BREAK → MAB → UART) frame timing.
 *
 * At 250000 baud 8N2 each byte is 11 bits. node-serialport `drain()` can return
 * once the OS/USB URB has accepted the buffer — before the FTDI UART has
 * finished shifting the last stop bit. Starting the next BREAK early corrupts
 * the frame tail and is especially visible on wireless DMX links.
 */

export const OPEN_DMX_BAUD = 250_000
/** Start bit + 8 data + 2 stop (DMX-512 8N2). */
export const OPEN_DMX_BITS_PER_BYTE = 11
/** Null start code + 512 slots. */
export const OPEN_DMX_FRAME_BYTES = 513

/**
 * FTDI break assert hold. Spec min is ~92 µs; USB round-trips cannot hit that,
 * so Open DMX implementations use ~0.5–1 ms. Longer is safe for receivers.
 */
export const OPEN_DMX_BREAK_MS = 1
/**
 * Mark-after-break after releasing FTDI break. Spec min ~12 µs; keep a short
 * host-side gap before UART TX so the line is high before the start-code edge.
 */
export const OPEN_DMX_MAB_MS = 0.2
/** Extra settle after calculated UART time before the next BREAK may start. */
export const OPEN_DMX_POST_TX_MARGIN_MS = 1.5

export function openDmxUartDurationMs(byteCount: number): number {
  if (!Number.isFinite(byteCount) || byteCount <= 0) return 0
  return (byteCount * OPEN_DMX_BITS_PER_BYTE * 1000) / OPEN_DMX_BAUD
}

/** Minimum wall time for one Open DMX frame (BREAK + MAB + UART + margin). */
export function openDmxMinFramePeriodMs(): number {
  return (
    OPEN_DMX_BREAK_MS +
    OPEN_DMX_MAB_MS +
    openDmxUartDurationMs(OPEN_DMX_FRAME_BYTES) +
    OPEN_DMX_POST_TX_MARGIN_MS
  )
}

/**
 * Wait until `performance.now()` reaches `endMs`.
 * Yields with setTimeout for the bulk, then spins for the last ~1 ms so short
 * BREAK/MAB holds are not inflated by Windows timer coarseness.
 */
export async function delayUntilHr(endMs: number): Promise<void> {
  for (;;) {
    const remaining = endMs - performance.now()
    if (remaining <= 0) return
    if (remaining > 1.25) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.max(1, Math.floor(remaining - 1)))
      })
      continue
    }
    while (performance.now() < endMs) {
      // spin for sub-ms precision
    }
    return
  }
}

export async function delayMsPrecise(ms: number): Promise<void> {
  if (!Number.isFinite(ms) || ms <= 0) return
  await delayUntilHr(performance.now() + ms)
}
