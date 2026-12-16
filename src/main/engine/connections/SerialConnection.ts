import { SerialPort } from 'serialport'
import { delayMsPrecise } from 'shared/openDmxTiming'

export interface SetOptions {
  brk?: boolean
  cts?: boolean
  dsr?: boolean
  dtr?: boolean
  rts?: boolean
}

export class SerialConnection {
  private writeInFlight = false
  private pendingWrite: Buffer | null = null
  private connection: SerialPort
  private onData: (data: Buffer) => void = () => {}

  private constructor(connection: SerialPort) {
    this.connection = connection
    this.connection.on('data', (data) => this.onData(data))
    connection.on('disconnect', (_d) => {
      console.log('Serial Disconnect')
    })
    connection.on('error', (e) => {
      console.error('Error', e)
    })
  }

  static async connect(path: string): Promise<SerialConnection> {
    return new Promise((resolve, reject) => {
      let connection = new SerialPort(
        {
          path,
          baudRate: 250000,
          dataBits: 8,
          stopBits: 2,
          parity: 'none',
        },
        (err: any) => {
          if (err) {
            reject(err)
          } else {
            resolve(new SerialConnection(connection))
          }
        }
      )
    })
  }

  isOpen(): boolean {
    return this.connection.isOpen
  }

  disconnect() {
    this.connection.close()
    this.connection.destroy()
  }

  /**
   * Apply line flags (e.g. FTDI BREAK), then hold for `ms` with a high-res delay
   * so Open DMX BREAK/MAB are not stretched by coarse Windows timers.
   */
  async set(options: SetOptions, ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      this.connection.set(options, (err) => {
        if (err) console.error(err)
        resolve()
      })
    })
    await delayMsPrecise(ms)
  }

  write(buffer: Buffer) {
    this.pendingWrite = buffer
    this.flushPendingWrite()
  }

  /**
   * Write `buffer` and resolve only after the serial port drains.
   * Used by Open DMX so the next BREAK cannot start mid-frame.
   */
  writeAsync(buffer: Buffer): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => resolve()

      if (!this.connection.isOpen || !this.connection.writable) {
        finish()
        return
      }

      // Wait out any coalesce-path write before taking exclusive ownership.
      const startExclusive = () => {
        if (this.writeInFlight) {
          this.drainWaiters.push(startExclusive)
          return
        }
        // Drop a stale pending coalesce write; exclusive callers own the line.
        this.pendingWrite = null
        this.writeInFlight = true
        this.connection.write(buffer, (err) => {
          if (err) console.error(err)
        })
        this.connection.drain(() => {
          this.writeInFlight = false
          this.flushDrainWaiters()
          if (this.pendingWrite !== null) {
            this.flushPendingWrite()
          }
          finish()
        })
      }

      startExclusive()
    })
  }

  private drainWaiters: Array<() => void> = []

  private flushDrainWaiters() {
    if (this.drainWaiters.length === 0) return
    const waiters = this.drainWaiters
    this.drainWaiters = []
    for (const waiter of waiters) waiter()
  }

  private flushPendingWrite() {
    if (this.writeInFlight || this.pendingWrite === null) {
      return
    }
    if (!this.connection.isOpen || !this.connection.writable) {
      return
    }

    const buffer = this.pendingWrite
    this.pendingWrite = null
    this.writeInFlight = true
    this.connection.write(buffer)
    this.connection.drain(() => {
      this.writeInFlight = false
      this.flushDrainWaiters()
      if (this.pendingWrite !== null) {
        this.flushPendingWrite()
      }
    })
  }

  writeAndAwaitReply(buffer: Buffer, timeoutMs = 500): Promise<Buffer | null> {
    return new Promise((resolve, _reject) => {
      this.onData = resolve
      this.write(buffer)
      setTimeout(() => {
        resolve(null)
      }, timeoutMs)
    })
  }
}
