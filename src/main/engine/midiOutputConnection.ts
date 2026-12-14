import { Output } from 'midi'
import {
  MidiOutConnections,
  ConnectionId,
  MidiDevice_t,
} from '../../shared/connection'

export type UpdatePayload = MidiOutConnections

interface Config {
  update_ms: number
  onUpdate: (status: UpdatePayload) => void
  getConnectable: () => ConnectionId[]
}

const outputs: Outputs = {}
type Outputs = { [portName: string]: Output }

let refOutput: Output | null = null
let midiOutputUnavailable = false
let midiOutputUnavailableLogged = false
let maintainInterval: ReturnType<typeof setInterval> | null = null

function noteMidiOutputUnavailable(err: unknown) {
  midiOutputUnavailable = true
  refOutput = null
  if (!midiOutputUnavailableLogged) {
    midiOutputUnavailableLogged = true
    console.warn(
      'MIDI output is unavailable; continuing without MIDI output.',
      err
    )
  }
}

function getRefOutput(): Output | null {
  if (midiOutputUnavailable) {
    return null
  }
  if (refOutput !== null) {
    return refOutput
  }
  try {
    refOutput = new Output()
    return refOutput
  } catch (err) {
    noteMidiOutputUnavailable(err)
    return null
  }
}

export function maintain(config: Config) {
  if (maintainInterval !== null) {
    clearInterval(maintainInterval)
    maintainInterval = null
  }
  maintainInterval = setInterval(() => {
    updateOutputs(config)
  }, config.update_ms)
  updateOutputs(config)
}

export function shutdownMidiOut(): void {
  if (maintainInterval !== null) {
    clearInterval(maintainInterval)
    maintainInterval = null
  }
  for (const portName of Object.keys(outputs)) {
    try {
      outputs[portName]?.closePort()
    } catch {
      /* ignore */
    }
    delete outputs[portName]
  }
}

export function sendToAllOpenOutputs(message: number[]): void {
  for (const portName of Object.keys(outputs)) {
    const out = outputs[portName]
    if (!out) continue
    try {
      if (out.isPortOpen()) {
        out.sendMessage(message)
      }
    } catch {
      /* ignore per-port failures */
    }
  }
}

export function hasOpenOutput(): boolean {
  for (const portName of Object.keys(outputs)) {
    try {
      if (outputs[portName]?.isPortOpen()) return true
    } catch {
      /* ignore */
    }
  }
  return false
}

function updateOutputs(config: Config) {
  const outputRef = getRefOutput()
  if (outputRef === null) {
    config.onUpdate({ available: [], connected: [] })
    return
  }

  let portCount = 0
  try {
    portCount = outputRef.getPortCount()
  } catch (err) {
    noteMidiOutputUnavailable(err)
    config.onUpdate({ available: [], connected: [] })
    return
  }

  const available: MidiDevice_t[] = []
  const connected: ConnectionId[] = []
  const connectable = config.getConnectable()

  for (let i = 0; i < portCount; i++) {
    let portName = ''
    try {
      portName = outputRef.getPortName(i)
    } catch {
      continue
    }
    available.push({
      connectionId: portName,
      name: portName,
    })
    if (outputs[portName] === undefined) {
      if (connectable.find((c) => c === portName)) {
        const opened = newOutput(i)
        if (opened !== null) {
          outputs[portName] = opened
        }
      }
    }
  }

  for (const oldPortName in outputs) {
    if (!available.find((d) => d.name === oldPortName)) {
      try {
        outputs[oldPortName]?.closePort()
      } catch {
        /* ignore */
      }
      delete outputs[oldPortName]
    }
    if (!connectable.find((c) => c === oldPortName)) {
      try {
        outputs[oldPortName]?.closePort()
      } catch {
        /* ignore */
      }
      delete outputs[oldPortName]
    }
  }

  for (const portName in outputs) {
    connected.push(portName)
  }

  config.onUpdate({
    available,
    connected,
  })
}

function newOutput(index: number): Output | null {
  try {
    const output = new Output()
    output.openPort(index)
    return output
  } catch (err) {
    console.warn('MIDI output port could not be opened.', err)
    return null
  }
}
