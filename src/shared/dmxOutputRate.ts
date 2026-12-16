/** Art-Net DMX packet period used by the output engine. */
export const ARTNET_DMX_PERIOD_MS = 1000 / 44

/**
 * Open DMX (FTDI break / RS-485) refresh bounds.
 * A full frame needs BREAK + MAB + ~22.6 ms UART + post-TX settle (~26 ms total),
 * so rates above ~38 Hz cannot complete without self-throttling. Wireless links
 * prefer more idle mark between frames — 25 Hz is a safer default than 30.
 */
export const OPEN_DMX_REFRESH_HZ_MIN = 5
export const OPEN_DMX_REFRESH_HZ_MAX = 40
export const OPEN_DMX_REFRESH_HZ_DEFAULT = 25

export function clampOpenDmxRefreshRateHz(hz: number): number {
  if (!Number.isFinite(hz)) return OPEN_DMX_REFRESH_HZ_DEFAULT
  return Math.min(
    OPEN_DMX_REFRESH_HZ_MAX,
    Math.max(OPEN_DMX_REFRESH_HZ_MIN, Math.round(hz))
  )
}

export interface DmxOutputRateDeviceState {
  connectable: {
    artNet: string[]
    dmx?: string[]
  }
  connectionSettings: {
    openDmxRefreshRateHz?: number
    sacnEnabled?: boolean
  }
}

/** Highest configured DMX output refresh among active connection targets. */
export function getConfiguredDmxOutputRateHz(
  device: DmxOutputRateDeviceState
): number {
  const configuredOpenDmx = clampOpenDmxRefreshRateHz(
    device.connectionSettings.openDmxRefreshRateHz ??
      OPEN_DMX_REFRESH_HZ_DEFAULT
  )

  let rateHz = configuredOpenDmx

  const artNetTarget = (device.connectable.artNet[0] ?? '').trim()
  if (artNetTarget.length > 0) {
    rateHz = Math.max(rateHz, 1000 / ARTNET_DMX_PERIOD_MS)
  }

  if (device.connectionSettings.sacnEnabled === true) {
    rateHz = Math.max(rateHz, 1000 / ARTNET_DMX_PERIOD_MS)
  }

  const hasUsbDmx = (device.connectable.dmx?.length ?? 0) > 0
  if (hasUsbDmx) {
    rateHz = Math.max(rateHz, 40)
  }

  return rateHz
}

export function getDmxOutputPollIntervalMs(
  device: DmxOutputRateDeviceState
): number {
  return 1000 / getConfiguredDmxOutputRateHz(device)
}
