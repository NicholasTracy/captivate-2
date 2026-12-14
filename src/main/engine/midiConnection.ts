import { Input } from 'midi'
import { parseMessage, MidiMessage } from '../../shared/midi'
import {
  MidiConnections,
  ConnectionId,
  MidiDevice_t,
} from '../../shared/connection'
import throttle from 'lodash.throttle'

export type UpdatePayload = MidiConnections
export type MessagePayload = MidiMessage

interface Config {
  update_ms: number
  onUpdate: (activeDevices: UpdatePayload) => void
  onMessage: (message: MessagePayload) => void
  /** MIDI realtime: 0xF8 clock, 0xFA start, 0xFC stop (single-byte messages). */
  onMidiSystemRealtime?: (status: number, wallMs: number) => void
  getConnectable: () => ConnectionId[]
}

const inputs: Inputs = {}
type Inputs = { [portName: string]: Input }

let refInput: Input | null = null
let midiInputUnavailable = false
let midiInputUnavailableLogged = false
let maintainInterval: ReturnType<typeof setInterval> | null = null

function noteMidiInputUnavailable(err: unknown) {
  midiInputUnavailable = true
  refInput = null
  if (!midiInputUnavailableLogged) {
    midiInputUnavailableLogged = true
    console.warn(
      'MIDI input is unavailable; continuing without MIDI input.',
      err
    )
  }
}

/** Construct the shared MIDI input on first use so a missing ALSA sequencer cannot throw at load. */
function getRefInput(): Input | null {
  if (midiInputUnavailable) {
    return null
  }
  if (refInput !== null) {
    return refInput
  }
  try {
    refInput = new Input()
    return refInput
  } catch (err) {
    noteMidiInputUnavailable(err)
    return null
  }
}

export function maintain(config: Config) {
  if (maintainInterval !== null) {
    clearInterval(maintainInterval)
    maintainInterval = null
  }
  maintainInterval = setInterval(() => {
    updateInputs(config)
  }, config.update_ms)
}

/** Stop MIDI polling and close all opened input ports (app shutdown). */
export function shutdownMidi(): void {
  if (maintainInterval !== null) {
    clearInterval(maintainInterval)
    maintainInterval = null
  }
  for (const portName of Object.keys(inputs)) {
    try {
      inputs[portName]?.closePort()
    } catch {
      /* ignore */
    }
    delete inputs[portName]
  }
}

function publishEmpty(config: Config) {
  config.onUpdate({
    available: [],
    connected: [],
  })
}

function updateInputs(config: Config) {
  const inputRef = getRefInput()
  if (inputRef === null) {
    publishEmpty(config)
    return
  }

  let portCount = 0
  try {
    portCount = inputRef.getPortCount()
  } catch (err) {
    noteMidiInputUnavailable(err)
    publishEmpty(config)
    return
  }

  const availableMidiDevice_ts: MidiDevice_t[] = []
  const connected: ConnectionId[] = []
  const connectable = config.getConnectable()

  for (let i = 0; i < portCount; i++) {
    let portName = ''
    try {
      portName = inputRef.getPortName(i)
    } catch {
      continue
    }
    availableMidiDevice_ts.push({
      connectionId: portName,
      name: portName,
    })
    if (inputs[portName] === undefined) {
      if (connectable.find((c) => c === portName)) {
        const opened = newInput(i, config)
        if (opened !== null) {
          inputs[portName] = opened
        }
      }
    }
  }

  for (const oldPortName in inputs) {
    if (!availableMidiDevice_ts.find((d) => d.name === oldPortName)) {
      delete inputs[oldPortName]
    }
    if (!connectable.find((c) => c === oldPortName)) {
      try {
        inputs[oldPortName]?.closePort()
      } catch {
        /* ignore */
      }
      delete inputs[oldPortName]
    }
  }

  for (const portName in inputs) {
    connected.push(portName)
  }

  let status: MidiConnections = {
    available: availableMidiDevice_ts,
    connected: connected,
  }

  config.onUpdate(status)
}

function newInput(index: number, config: Config): Input | null {
  try {
    const input = new Input()

    input.on('message', (_dt, message) => {
      const status = message[0]
      if (
        status === 0xf8 ||
        status === 0xfa ||
        status === 0xfc
      ) {
        config.onMidiSystemRealtime?.(status, Date.now())
        return
      }
      const midiMessage = parseMessage(message)
      if (midiMessage) config.onMessage(midiMessage)
      // I think dt is the seconds since the last message
      // I'm not sure what that's good for yet?
    })

    input.openPort(index)

    return input
  } catch (err) {
    console.warn('MIDI input port could not be opened.', err)
    return null
  }
}

export class ThrottleMap<T> {
  throttles: { [id: string]: ReturnType<typeof throttle> | undefined } = {}
  f: (arg: T) => void
  period: number

  constructor(f: (arg: T) => void, period: number) {
    this.f = f
    this.period = period
  }

  call(id: string, arg: any) {
    let throttled = this.throttles[id]
    if (throttled === undefined) {
      // leading and trailing set to true ensures that the first and last midi note during the interval are always sent
      throttled = throttle(this.f, this.period, {
        leading: true,
        trailing: true,
      })
      this.throttles[id] = throttled
    }
    throttled(arg)
  }
}
