import type { LotusLanternDiscoveredDevice } from '../../shared/lotusLantern/transport'
import { upsertLotusLanternToy } from '../redux/dmxSlice'
import { store } from '../redux/store'
import {
  cancelLotusLanternScan,
  connectLotusLanternBluetoothDevice,
  onLotusLanternScanDevices,
  requestLotusLanternBluetoothDevice,
} from './bluetooth'

export interface LotusLanternScanSnapshot {
  scanning: boolean
  discovered: LotusLanternDiscoveredDevice[]
  error: string | null
  showAllDevices: boolean
}

let scanning = false
let discovered: LotusLanternDiscoveredDevice[] = []
let error: string | null = null
let showAllDevices = false
let findGeneration = 0
const listeners = new Set<() => void>()

onLotusLanternScanDevices((devices) => {
  discovered = devices
  notify()
})

function notify() {
  for (const listener of listeners) listener()
}

export function getLotusLanternScanSnapshot(): LotusLanternScanSnapshot {
  return { scanning, discovered, error, showAllDevices }
}

export function subscribeLotusLanternScan(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setLotusLanternShowAllDevices(next: boolean) {
  showAllDevices = next === true
  notify()
}

/** Starts Find. Survives leaving the Lotus Lantern page. */
export async function startLotusLanternFind() {
  if (scanning) return
  const generation = ++findGeneration
  error = null
  scanning = true
  discovered = []
  notify()
  try {
    const device = await requestLotusLanternBluetoothDevice()
    if (generation !== findGeneration) return
    await connectLotusLanternBluetoothDevice(device)
    store.dispatch(
      upsertLotusLanternToy({
        deviceId: device.id,
        name: device.name?.trim() || 'Lotus Lantern toy',
      })
    )
  } catch (err) {
    if (generation !== findGeneration) return
    const message = err instanceof Error ? err.message : 'Bluetooth scan failed'
    if (!/cancel/i.test(message)) {
      error = message
    }
  } finally {
    if (generation === findGeneration) {
      scanning = false
      cancelLotusLanternScan()
      notify()
    }
  }
}

export function stopLotusLanternFind() {
  if (!scanning && discovered.length === 0 && error === null) return
  findGeneration += 1
  scanning = false
  discovered = []
  cancelLotusLanternScan()
  notify()
}

export function setLotusLanternScanError(message: string | null) {
  error = message
  notify()
}
