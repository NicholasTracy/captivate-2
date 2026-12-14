import dgram from 'node:dgram'
import { isIPv4 } from 'node:net'
import { EngineContext } from 'main/engine/engineContext'
import {
  defaultSacnRoute,
  sacnMulticastAddress,
  SACN_PORT,
} from '../../../../shared/sacn'
import {
  createSacnCid,
  createSacnPacketBuffer,
  writeSacnDataPacket,
} from './sacnPacket'

const SACN_PERIOD_MS = 1000 / 44

export class SacnManager {
  private client: dgram.Socket
  private intervalHandle: NodeJS.Timeout
  private destroyed = false
  private cid = createSacnCid()
  private sequenceByUniverse = new Map<number, number>()
  private packet = createSacnPacketBuffer()
  private multicastReady = false

  constructor(c: EngineContext) {
    this.client = dgram.createSocket('udp4')
    this.client.on('error', (err) => {
      console.error(`sACN UDP Error: ${err}`)
    })
    try {
      this.client.bind(() => {
        try {
          this.client.setMulticastTTL(16)
          this.multicastReady = true
        } catch (err) {
          console.error('sACN multicast setup failed:', err)
        }
      })
    } catch (err) {
      console.error('sACN bind failed:', err)
    }

    this.intervalHandle = setInterval(() => {
      this.sendFrame(c)
    }, SACN_PERIOD_MS)
  }

  private sendFrame(c: EngineContext) {
    if (this.destroyed) return
    const controlState = c.controlState()
    if (!controlState) return
    const settings = controlState.control.device.connectionSettings
    if (settings.sacnEnabled !== true) return

    const dmxOutByUniverse = c.realtimeState().dmxOutByUniverse
    const universes =
      dmxOutByUniverse.length > 0
        ? dmxOutByUniverse
        : [c.realtimeState().dmxOut]
    const routes = settings.sacnByUniverse ?? {}
    const priority = settings.sacnPriority

    universes.forEach((universe, universeIndex) => {
      const captivateUniverse = universeIndex + 1
      const route = routes[captivateUniverse] ?? defaultSacnRoute(captivateUniverse)
      if (route.enabled === false) return

      const sacnUniverse = route.universe
      const destination = route.destination.trim()
      const target =
        destination.length > 0 && isIPv4(destination)
          ? destination
          : destination.length > 0
            ? ''
            : sacnMulticastAddress(sacnUniverse)
      if (target.length === 0) return
      if (target.startsWith('239.255.') && !this.multicastReady) {
        // Binding may still be in progress; multicast send can still succeed after bind.
      }

      const previous = this.sequenceByUniverse.get(captivateUniverse) ?? 0
      const sequence = previous >= 255 ? 0 : previous + 1
      this.sequenceByUniverse.set(captivateUniverse, sequence)

      writeSacnDataPacket(this.packet, {
        cid: this.cid,
        universe,
        sacnUniverse,
        sequence,
        priority,
      })

      // UDP send is async, and the next universe reuses this buffer.
      const payload = Buffer.from(this.packet)
      this.client.send(payload, SACN_PORT, target, (err) => {
        if (err) {
          console.error(`sACN UDP Error: ${err}`)
        }
      })
    })
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    clearInterval(this.intervalHandle)
    try {
      this.client.close()
    } catch {
      /* ignore */
    }
  }
}
