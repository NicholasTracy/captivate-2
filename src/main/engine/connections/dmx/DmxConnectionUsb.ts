import { DmxDeviceUsb_t, DmxUsbDeviceType } from 'shared/connection'
import { SerialConnection } from '../SerialConnection'
import DmxUsbPro, { isDmxUsbPro } from './DmxUsbPro'
import OpenDmxUsb from './OpenDmxUsb'
import { EngineContext } from 'main/engine/engineContext'
import { DmxUsbDeviceConfig } from './DmxUsbDeviceConfig'

const configByDeviceType: { [key in DmxUsbDeviceType]: DmxUsbDeviceConfig } = {
  DmxUsbPro,
  OpenDmxUsb,
}

export class DmxConnectionUsb {
  type = 'DmxConnectionUsb'
  device: DmxDeviceUsb_t
  private serialConnection: SerialConnection
  private timeoutHandle: NodeJS.Timeout | null = null
  private config: DmxUsbDeviceConfig
  private c: EngineContext
  private stopped = false
  private sendInFlight = false
  /** Whether this connection was opened with "force USB Pro / widget protocol" from settings. */
  private readonly forcedWidgetProtocol: boolean

  private constructor(
    device: DmxDeviceUsb_t,
    serialConnection: SerialConnection,
    c: EngineContext,
    forcedWidgetProtocol: boolean
  ) {
    this.c = c
    this.device = device
    this.serialConnection = serialConnection
    this.forcedWidgetProtocol = forcedWidgetProtocol
    this.config = configByDeviceType[device.type as DmxUsbDeviceType]
    this.device.name = this.config.name
    this.scheduleNext(0)
  }

  static async create(
    device: DmxDeviceUsb_t,
    c: EngineContext
  ): Promise<DmxConnectionUsb> {
    const serialConnection = await SerialConnection.connect(device.path)

    const settings = c.controlState()?.control.device.connectionSettings
    const forceWidget =
      settings?.dmxUsbUseWidgetProtocolByDevice?.[device.connectionId] === true

    const isPro = forceWidget || (await isDmxUsbPro(serialConnection))

    device.type = isPro ? 'DmxUsbPro' : 'OpenDmxUsb'

    return new DmxConnectionUsb(device, serialConnection, c, forceWidget)
  }

  usesForcedWidgetProtocol(): boolean {
    return this.forcedWidgetProtocol
  }

  /**
   * Schedule the next send after `delayMs`. Cadence is "complete previous frame,
   * then wait remaining period" so Open DMX never overlaps BREAK with an in-flight TX.
   */
  private scheduleNext(delayMs: number) {
    if (this.stopped) return
    if (this.timeoutHandle !== null) {
      clearTimeout(this.timeoutHandle)
      this.timeoutHandle = null
    }
    this.timeoutHandle = setTimeout(() => {
      void this.tick()
    }, Math.max(0, delayMs))
  }

  private async tick() {
    if (this.stopped) return

    const startedAt = performance.now()

    if (!this.sendInFlight) {
      this.sendInFlight = true
      try {
        await this.sendDmx()
      } catch (err) {
        console.error('DMX USB send failed', err)
      } finally {
        this.sendInFlight = false
      }
    }

    if (this.stopped) return

    const hz = Math.max(1, this.config.refreshHz(this.c))
    const periodMs = 1000 / hz
    const elapsed = performance.now() - startedAt
    // If the frame took longer than the period, send the next one immediately
    // (self-throttles instead of stacking overlapping BREAK/data).
    this.scheduleNext(Math.max(0, periodMs - elapsed))
  }

  isOpen(): boolean {
    return this.serialConnection.isOpen()
  }

  disconnect() {
    this.stopped = true
    if (this.timeoutHandle !== null) {
      clearTimeout(this.timeoutHandle)
      this.timeoutHandle = null
    }
    this.serialConnection.disconnect()
  }

  private getAssignedUniverse(): number {
    const controlState = this.c.controlState()
    if (controlState === null) {
      return 1
    }

    const universeCount =
      controlState.control.device.connectionSettings.universeCount ?? 1
    const assignedUniverse =
      controlState.control.device.connectionSettings.dmxUniverseByDevice?.[
        this.device.connectionId
      ] ?? 1

    if (!Number.isFinite(assignedUniverse)) return 1
    return Math.min(Math.max(1, Math.round(assignedUniverse)), universeCount)
  }

  private async sendDmx() {
    const realtimeState = this.c.realtimeState()
    const universeIndex = this.getAssignedUniverse() - 1
    const universe =
      realtimeState.dmxOutByUniverse[universeIndex] ?? realtimeState.dmxOut

    // Snapshot so channel values cannot tear while we build / TX the frame.
    const snapshot =
      Array.isArray(universe) && universe.length > 0
        ? universe.slice()
        : universe

    await this.config.sendUniverse(snapshot, this.serialConnection)
  }
}
