import { store } from '../redux/store'
import { realtimeStore } from '../redux/realtimeStore'
import {
  computeLotusLanternOutputs,
  lotusLanternOutputFrames,
  lotusLanternOutputSignature,
} from '../../shared/lotusLantern/output'
import { writeLotusLanternFrames } from '../../shared/lotusLantern/transport'
import {
  isLotusLanternDeviceConnected,
  lotusLanternWebBluetoothTransport,
  reconnectLotusLanternPermittedDevices,
} from './bluetooth'

const lastSignatureByToyId = new Map<string, string>()
let timer: number | null = null
let writing = false
let reconnectAttempted = false

async function tick() {
  if (writing) return
  const state = store.getState()
  if (state.gui.lotusLanternEnabled !== true) {
    lastSignatureByToyId.clear()
    return
  }
  const lotus = state.dmx.present.lotusLantern
  if (lotus === undefined || lotus.toys.length === 0) return

  if (!reconnectAttempted) {
    reconnectAttempted = true
    void reconnectLotusLanternPermittedDevices(lotus.toys.map((toy) => toy.deviceId))
  }

  const light = state.control.present.light
  const scene = light.byId[light.active]
  const outputs = computeLotusLanternOutputs({
    state: lotus,
    splitScenes: scene?.splitScenes ?? [],
    splitStates: realtimeStore.getState().splitStates,
    master: state.control.present.master,
    blackout: state.gui.blackout === true,
    groupIntensity: state.control.present.groupIntensity,
  })

  writing = true
  try {
    for (const output of outputs) {
      if (!isLotusLanternDeviceConnected(output.deviceId)) continue
      const signature = lotusLanternOutputSignature(output)
      if (lastSignatureByToyId.get(output.toyId) === signature) continue
      try {
        await writeLotusLanternFrames({
          transport: lotusLanternWebBluetoothTransport,
          deviceId: output.deviceId,
          deviceName: output.name,
          frames: lotusLanternOutputFrames(output),
        })
        lastSignatureByToyId.set(output.toyId, signature)
      } catch (error) {
        console.warn('Lotus Lantern write failed', output.name, error)
      }
    }
  } finally {
    writing = false
  }
}

export function startLotusLanternRuntime() {
  if (timer !== null) return
  timer = window.setInterval(() => {
    void tick()
  }, 80)
}

export function stopLotusLanternRuntime() {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}

export async function syncLotusLanternGroup(groupName: string) {
  const state = store.getState()
  if (state.gui.lotusLanternEnabled !== true) return
  const lotus = state.dmx.present.lotusLantern
  const light = state.control.present.light
  const scene = light.byId[light.active]
  const outputs = computeLotusLanternOutputs({
    state: lotus,
    splitScenes: scene?.splitScenes ?? [],
    splitStates: realtimeStore.getState().splitStates,
    master: state.control.present.master,
    blackout: state.gui.blackout === true,
    groupIntensity: state.control.present.groupIntensity,
  })
  const needle = groupName.trim().toLowerCase()
  for (const output of outputs) {
    if (!output.groups.some((group) => group.trim().toLowerCase() === needle)) {
      continue
    }
    if (!isLotusLanternDeviceConnected(output.deviceId)) continue
    lastSignatureByToyId.delete(output.toyId)
    await writeLotusLanternFrames({
      transport: lotusLanternWebBluetoothTransport,
      deviceId: output.deviceId,
      deviceName: output.name,
      frames: lotusLanternOutputFrames(output),
    })
    lastSignatureByToyId.set(output.toyId, lotusLanternOutputSignature(output))
  }
}

export function forgetLotusLanternOutputSignature(toyId: string) {
  lastSignatureByToyId.delete(toyId)
}
