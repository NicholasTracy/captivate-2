/**
 * ResizeObserver callbacks that change layout during delivery make Chromium
 * report "ResizeObserver loop completed with undelivered notifications" as a
 * window error. Run those callbacks on the next animation frame instead.
 */
export function installDeferredResizeObserver() {
  if (typeof window === 'undefined' || typeof window.ResizeObserver !== 'function') {
    return
  }
  const current = window.ResizeObserver as typeof ResizeObserver & {
    __captivateDeferred?: boolean
  }
  if (current.__captivateDeferred) {
    return
  }

  const NativeResizeObserver = window.ResizeObserver

  class DeferredResizeObserver implements ResizeObserver {
    private readonly inner: ResizeObserver
    private frame = 0
    private pending: ResizeObserverEntry[] | null = null

    constructor(private readonly callback: ResizeObserverCallback) {
      this.inner = new NativeResizeObserver((entries) => {
        this.pending = entries
        if (this.frame !== 0) {
          return
        }
        this.frame = window.requestAnimationFrame(() => {
          this.frame = 0
          const next = this.pending
          this.pending = null
          if (next !== null) {
            this.callback(next, this)
          }
        })
      })
    }

    observe(target: Element, options?: ResizeObserverOptions) {
      this.inner.observe(target, options)
    }

    unobserve(target: Element) {
      this.inner.unobserve(target)
    }

    disconnect() {
      this.inner.disconnect()
      if (this.frame !== 0) {
        window.cancelAnimationFrame(this.frame)
        this.frame = 0
      }
      this.pending = null
    }
  }

  ;(DeferredResizeObserver as unknown as { __captivateDeferred?: boolean }).__captivateDeferred =
    true
  window.ResizeObserver =
    DeferredResizeObserver as unknown as typeof ResizeObserver
}

function isBenignResizeObserverMessage(message: string) {
  return (
    message.includes('ResizeObserver loop completed with undelivered notifications') ||
    message.includes('ResizeObserver loop limit exceeded')
  )
}

/** Drop the benign ResizeObserver loop notification before it is reported as an uncaught error. */
export function installResizeObserverErrorFilter() {
  if (typeof window === 'undefined') {
    return
  }
  window.addEventListener(
    'error',
    (event) => {
      const message = event.message ?? ''
      if (!isBenignResizeObserverMessage(message)) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    true
  )
}

installDeferredResizeObserver()
installResizeObserverErrorFilter()
