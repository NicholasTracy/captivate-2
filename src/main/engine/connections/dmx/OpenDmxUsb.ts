import { EngineContext } from 'main/engine/engineContext'
import { DmxUsbDeviceConfig } from './DmxUsbDeviceConfig'
import { DMX_MAX_VALUE, DMX_MIN_VALUE, DMX_NUM_CHANNELS } from 'shared/dmxFixtures'
import {
  clampOpenDmxRefreshRateHz,
  OPEN_DMX_REFRESH_HZ_DEFAULT,
} from 'shared/dmxOutputRate'

const cfg: DmxUsbDeviceConfig = {
  refreshHz: (c: EngineContext) => {
    return clampOpenDmxRefreshRateHz(
      c.controlState()?.control.device.connectionSettings
        .openDmxRefreshRateHz ?? OPEN_DMX_REFRESH_HZ_DEFAULT
    )
  },
  sendUniverse: async (universe, connection) => {
    // Build the full frame before touching the line so BREAK/MAB/data stay atomic.
    const universeBuffer = Buffer.alloc(513, 0)

    for (let index = 0; index < DMX_NUM_CHANNELS; index++) {
      const raw = universe[index]
      const value = Number.isFinite(raw)
        ? Math.max(DMX_MIN_VALUE, Math.min(DMX_MAX_VALUE, Math.round(raw)))
        : 0
      universeBuffer[index + 1] = value
    }

    // FTDI Open DMX: assert BREAK, release (MAB), then TX start-code + 512 slots.
    // writeAsync drains before return so the next frame cannot BREAK mid-UART TX.
    await connection.set({ brk: true, rts: false }, 1)
    await connection.set({ brk: false, rts: false }, 1)
    await connection.writeAsync(universeBuffer)
  },
  name: 'Open Dmx Usb',
}

export default cfg
