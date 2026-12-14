import { randomBytes } from 'node:crypto'
import {
  DMX_MAX_VALUE,
  DMX_MIN_VALUE,
  DMX_NUM_CHANNELS,
} from '../../../../shared/dmxFixtures'
import {
  SACN_PACKET_LENGTH,
  clampSacnPriority,
  clampSacnUniverse,
} from '../../../../shared/sacn'

const ACN_PACKET_IDENTIFIER = Buffer.from('ASC-E1.17\0\0\0', 'ascii')
const SOURCE_NAME = 'Captivate 2'

function flagsAndLength(length: number): number {
  return 0x7000 | (length & 0x0fff)
}

export function createSacnCid(): Buffer {
  return randomBytes(16)
}

export function writeSacnDataPacket(
  packet: Buffer,
  options: {
    cid: Buffer
    universe: number[]
    sacnUniverse: number
    sequence: number
    priority: number
  }
): void {
  packet.fill(0)
  packet.writeUInt16BE(0x0010, 0)
  packet.writeUInt16BE(0x0000, 2)
  ACN_PACKET_IDENTIFIER.copy(packet, 4)

  packet.writeUInt16BE(flagsAndLength(SACN_PACKET_LENGTH - 16), 16)
  packet.writeUInt32BE(0x00000004, 18)
  options.cid.copy(packet, 22, 0, 16)

  packet.writeUInt16BE(flagsAndLength(SACN_PACKET_LENGTH - 38), 38)
  packet.writeUInt32BE(0x00000002, 40)
  packet.write(SOURCE_NAME, 44, 64, 'utf8')
  packet[108] = clampSacnPriority(options.priority)
  packet.writeUInt16BE(0, 109)
  packet[111] = options.sequence & 0xff
  packet[112] = 0
  packet.writeUInt16BE(clampSacnUniverse(options.sacnUniverse, 1), 113)

  packet.writeUInt16BE(flagsAndLength(SACN_PACKET_LENGTH - 115), 115)
  packet[117] = 0x02
  packet[118] = 0xa1
  packet.writeUInt16BE(0x0000, 119)
  packet.writeUInt16BE(0x0001, 121)
  packet.writeUInt16BE(1 + DMX_NUM_CHANNELS, 123)
  packet[125] = 0x00

  const count = Math.min(DMX_NUM_CHANNELS, options.universe.length)
  for (let index = 0; index < count; index++) {
    const raw = options.universe[index]
    packet[126 + index] = Number.isFinite(raw)
      ? Math.max(DMX_MIN_VALUE, Math.min(DMX_MAX_VALUE, Math.round(raw)))
      : 0
  }
}

export function createSacnPacketBuffer(): Buffer {
  return Buffer.alloc(SACN_PACKET_LENGTH)
}
