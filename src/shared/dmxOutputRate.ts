/** Art-Net DMX packet period used by the output engine. */
export const ARTNET_DMX_PERIOD_MS = 1000 / 44

/**
 * Open DMX (FTDI break / RS-485) refresh bounds.
 * A full 513-byte DMX frame at 250 kbaud needs ~23 ms on the wire after break/MAB,
 * so rates above ~40 Hz cannot complete without overlapping frames.
 */
export const OPEN_DMX_REFRESH_HZ_MIN = 5
export const OPEN_DMX_REFRESH_HZ_MAX = 40
export const OPEN_DMX_REFRESH_HZ_DEFAULT = 30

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
