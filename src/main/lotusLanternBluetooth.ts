import { BrowserWindow, ipcMain, type WebContents } from 'electron'
import ipcChannels from '../shared/ipc_channels'
import type { LotusLanternDiscoveredDevice } from '../shared/lotusLantern/transport'

type ChooseCallback = (deviceId: string) => void

let pendingCallback: ChooseCallback | null = null
let pendingChosenId: string | null = null
let scanTarget: WebContents | null = null
const discovered = new Map<string, LotusLanternDiscoveredDevice>()

function publishScanList() {
  if (scanTarget === null || scanTarget.isDestroyed()) return
  scanTarget.send(
    ipcChannels.lotus_bt_scan_devices,
    Array.from(discovered.values())
  )
}

function finishChoice(deviceId: string) {
  const callback = pendingCallback
  pendingCallback = null
  pendingChosenId = null
  if (callback !== null) {
    callback(deviceId)
  }
}

export function attachLotusLanternBluetooth(window: BrowserWindow) {
  window.webContents.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault()
    scanTarget = window.webContents
    pendingCallback = callback
    for (const device of deviceList) {
      const name =
        typeof device.deviceName === 'string' && device.deviceName.trim().length > 0
          ? device.deviceName.trim()
          : `Bluetooth ${device.deviceId.slice(0, 8)}`
      discovered.set(device.deviceId, {
        deviceId: device.deviceId,
        name,
      })
    }
    publishScanList()
    if (pendingChosenId !== null) {
      const chosen = pendingChosenId
      pendingChosenId = null
      finishChoice(chosen)
    }
  })
}

export function registerLotusLanternBluetoothIpc() {
  ipcMain.on(ipcChannels.lotus_bt_choose_device, (_event, deviceId: unknown) => {
    if (typeof deviceId !== 'string' || deviceId.trim().length === 0) {
      return
    }
    if (pendingCallback !== null) {
      finishChoice(deviceId.trim())
      return
    }
    pendingChosenId = deviceId.trim()
  })

  ipcMain.on(ipcChannels.lotus_bt_cancel_scan, () => {
    discovered.clear()
    pendingChosenId = null
    finishChoice('')
    publishScanList()
  })
}
