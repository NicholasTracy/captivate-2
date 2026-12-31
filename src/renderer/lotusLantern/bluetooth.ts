import ipc_channels from '../../shared/ipc_channels'

const maybeWindow = typeof window !== 'undefined' ? (window as any) : undefined
const ipcRenderer =
  maybeWindow?.electron?.ipcRenderer ??
  ({
    on: () => undefined,
    send: () => undefined,
  } as {
    on: (channel: string, handler: (...args: any[]) => void) => void
    send: (channel: string, ...args: any[]) => void
  })
import {
  LOTUS_LANTERN_FALLBACK_SERVICE_UUID,
  LOTUS_LANTERN_FALLBACK_WRITE_UUID,
  LOTUS_LANTERN_SERVICE_UUID,
  LOTUS_LANTERN_WRITE_UUID,
  lotusLanternNameLooksSupported,
} from '../../shared/lotusLantern/protocol'
import type {
  LotusLanternDiscoveredDevice,
  LotusLanternTransport,
} from '../../shared/lotusLantern/transport'

type BluetoothRemoteGATTCharacteristicLike = {
  writeValue: (value: BufferSource) => Promise<void>
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>
}

type ConnectedToy = {
  device: BluetoothDevice
  characteristic: BluetoothRemoteGATTCharacteristicLike
}

const connected = new Map<string, ConnectedToy>()
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

export function subscribeLotusLanternConnections(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function lotusLanternConnectedDeviceIds(): string[] {
  return Array.from(connected.keys())
}

export function isLotusLanternDeviceConnected(deviceId: string): boolean {
  return connected.has(deviceId)
}

function bluetoothAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.bluetooth !== 'undefined' &&
    typeof navigator.bluetooth.requestDevice === 'function'
  )
}

async function getWriteCharacteristic(
  server: BluetoothRemoteGATTServer
): Promise<BluetoothRemoteGATTCharacteristicLike> {
  try {
    const service = await server.getPrimaryService(LOTUS_LANTERN_SERVICE_UUID)
    return await service.getCharacteristic(LOTUS_LANTERN_WRITE_UUID)
  } catch {
    const service = await server.getPrimaryService(
      LOTUS_LANTERN_FALLBACK_SERVICE_UUID
    )
    return await service.getCharacteristic(LOTUS_LANTERN_FALLBACK_WRITE_UUID)
  }
}

export async function connectLotusLanternBluetoothDevice(
  device: BluetoothDevice
): Promise<void> {
  if (device.gatt === undefined) {
    throw new Error('This Bluetooth device does not expose GATT')
  }
  const server = device.gatt.connected
    ? device.gatt
    : await device.gatt.connect()
  const characteristic = await getWriteCharacteristic(server)
  connected.set(device.id, { device, characteristic })
  device.addEventListener('gattserverdisconnected', () => {
    connected.delete(device.id)
    notify()
  })
  notify()
}

export async function disconnectLotusLanternBluetoothDevice(
  deviceId: string
): Promise<void> {
  const entry = connected.get(deviceId)
  if (entry === undefined) return
  try {
    entry.device.gatt?.disconnect()
  } catch {
    /* ignore */
  }
  connected.delete(deviceId)
  notify()
}

export function cancelLotusLanternScan() {
  ipcRenderer.send(ipc_channels.lotus_bt_cancel_scan)
}

export function chooseLotusLanternScanDevice(deviceId: string) {
  ipcRenderer.send(ipc_channels.lotus_bt_choose_device, deviceId)
}

export function onLotusLanternScanDevices(
  handler: (devices: LotusLanternDiscoveredDevice[]) => void
): () => void {
  const unsubscribe = ipcRenderer.on(
    ipc_channels.lotus_bt_scan_devices,
    (devices: LotusLanternDiscoveredDevice[]) => {
      handler(Array.isArray(devices) ? devices : [])
    }
  ) as unknown as (() => void) | void
  return typeof unsubscribe === 'function' ? unsubscribe : () => undefined
}

export async function requestLotusLanternBluetoothDevice(): Promise<BluetoothDevice> {
  if (!bluetoothAvailable()) {
    throw new Error(
      'Bluetooth is not available in this window. Lotus Lantern needs Web Bluetooth on the main Captivate window.'
    )
  }
  return navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      LOTUS_LANTERN_SERVICE_UUID,
      LOTUS_LANTERN_WRITE_UUID,
      LOTUS_LANTERN_FALLBACK_SERVICE_UUID,
      LOTUS_LANTERN_FALLBACK_WRITE_UUID,
    ],
  })
}

export async function reconnectLotusLanternPermittedDevices(
  deviceIds: readonly string[]
): Promise<void> {
  if (!bluetoothAvailable() || typeof navigator.bluetooth.getDevices !== 'function') {
    return
  }
  const permitted = await navigator.bluetooth.getDevices()
  for (const device of permitted) {
    if (!deviceIds.includes(device.id) || connected.has(device.id)) continue
    try {
      await connectLotusLanternBluetoothDevice(device)
    } catch {
      /* stay disconnected until the user finds/connects again */
    }
  }
}

/** User-initiated reconnect for a saved toy. Throws if Bluetooth cannot start. */
export async function connectLotusLanternSavedDevice(
  deviceId: string
): Promise<boolean> {
  if (!bluetoothAvailable()) {
    throw new Error(
      'Bluetooth is not available in this window. Lotus Lantern needs Web Bluetooth on the main Captivate window.'
    )
  }
  if (connected.has(deviceId)) return true
  if (typeof navigator.bluetooth.getDevices === 'function') {
    const permitted = await navigator.bluetooth.getDevices()
    const match = permitted.find((device) => device.id === deviceId)
    if (match !== undefined) {
      await connectLotusLanternBluetoothDevice(match)
      return true
    }
  }
  return false
}

export function lotusLanternScanLooksLikeToy(name: string): boolean {
  return lotusLanternNameLooksSupported(name)
}

export const lotusLanternWebBluetoothTransport: LotusLanternTransport = {
  isConnected(deviceId: string) {
    return connected.has(deviceId)
  },
  async write(deviceId: string, frame: Uint8Array) {
    const entry = connected.get(deviceId)
    if (entry === undefined) {
      throw new Error(`Lotus Lantern toy ${deviceId} is not connected`)
    }
    const copy = Uint8Array.from(frame)
    if (typeof entry.characteristic.writeValueWithoutResponse === 'function') {
      try {
        await entry.characteristic.writeValueWithoutResponse(copy)
        return
      } catch {
        /* fall through to write-with-response */
      }
    }
    await entry.characteristic.writeValue(copy)
  },
}
