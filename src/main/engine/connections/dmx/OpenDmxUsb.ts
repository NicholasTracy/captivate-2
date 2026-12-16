import { EngineContext } from 'main/engine/engineContext'
import { DmxUsbDeviceConfig } from './DmxUsbDeviceConfig'
import { DMX_MAX_VALUE, DMX_MIN_VALUE, DMX_NUM_CHANNELS } from 'shared/dmxFixtures'
import {
  clampOpenDmxRefreshRateHz,
  OPEN_DMX_REFRESH_HZ_DEFAULT,
} from 'shared/dmxOutputRate'
import {
  delayUntilHr,
  OPEN_DMX_BREAK_MS,
  OPEN_DMX_FRAME_BYTES,
  OPEN_DMX_MAB_MS,
  OPEN_DMX_POST_TX_MARGIN_MS,
  openDmxUartDurationMs,
} from 'shared/openDmxTiming'

const cfg: DmxUsbDeviceConfig = {
  refreshHz: (c: EngineContext) => {
    return clampOpenDmxRefreshRateHz(
      c.controlState()?.control.device.connectionSettings
        .openDmxRefreshRateHz ?? OPEN_DMX_REFRESH_HZ_DEFAULT
    )
  },
  sendUniverse: async (universe, connection) => {
    // Build the full frame before touching the line so BREAK/MAB/data stay atomic.
    const universeBuffer = Buffer.alloc(OPEN_DMX_FRAME_BYTES, 0)

    for (let index = 0; index < DMX_NUM_CHANNELS; index++) {
      const raw = universe[index]
      const value = Number.isFinite(raw)
        ? Math.max(DMX_MIN_VALUE, Math.min(DMX_MAX_VALUE, Math.round(raw)))
        : 0
      universeBuffer[index + 1] = value
    }

    // FTDI Open DMX: assert BREAK, release (MAB), then TX start-code + 512 slots.
    await connection.set({ brk: true, rts: false }, OPEN_DMX_BREAK_MS)
    await connection.set({ brk: false, rts: false }, OPEN_DMX_MAB_MS)

    // drain() alone is not enough on FTDI VCP — it can return before the UART
    // finishes the last stop bit. Hold until calculated wire time + margin so
    // the next frame's BREAK cannot clip the tail (wireless DMX is intolerant).
    const txStartedAt = performance.now()
    await connection.writeAsync(universeBuffer)
    const wireDoneAt =
      txStartedAt +
      openDmxUartDurationMs(universeBuffer.length) +
      OPEN_DMX_POST_TX_MARGIN_MS
    await delayUntilHr(wireDoneAt)
  },
  name: 'Open Dmx Usb',
}

export default cfg
