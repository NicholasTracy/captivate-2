import {
  LOTUS_LANTERN_WRITE_GAP_MS,
  prepareLotusLanternWrite,
} from './protocol'

export interface LotusLanternDiscoveredDevice {
  deviceId: string
  name: string
}

export interface LotusLanternTransport {
  write(deviceId: string, frame: Uint8Array, deviceName?: string): Promise<void>
  isConnected(deviceId: string): boolean
}

export class MockLotusLanternTransport implements LotusLanternTransport {
  readonly writes: Array<{ deviceId: string; frame: Uint8Array }> = []
  private connected = new Set<string>()

  connect(deviceId: string) {
    this.connected.add(deviceId)
  }

  disconnect(deviceId: string) {
    this.connected.delete(deviceId)
  }

  isConnected(deviceId: string): boolean {
    return this.connected.has(deviceId)
  }

  async write(deviceId: string, frame: Uint8Array): Promise<void> {
    if (!this.connected.has(deviceId)) {
      throw new Error(`Mock Lotus Lantern device ${deviceId} is not connected`)
    }
    this.writes.push({ deviceId, frame: Uint8Array.from(frame) })
  }
}

export async function writeLotusLanternFrames(opts: {
  transport: LotusLanternTransport
  deviceId: string
  deviceName?: string
  frames: readonly Uint8Array[]
  gapMs?: number
  sleep?: (ms: number) => Promise<void>
}): Promise<void> {
  const gapMs = opts.gapMs ?? LOTUS_LANTERN_WRITE_GAP_MS
  const sleep =
    opts.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  for (let i = 0; i < opts.frames.length; i++) {
    const prepared = prepareLotusLanternWrite(opts.frames[i]!, opts.deviceName)
    await opts.transport.write(opts.deviceId, prepared, opts.deviceName)
    if (i < opts.frames.length - 1 && gapMs > 0) {
      await sleep(gapMs)
    }
  }
}
