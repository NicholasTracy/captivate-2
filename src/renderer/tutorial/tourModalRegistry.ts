type TourModalCloser = () => void

const closers = new Set<TourModalCloser>()
let tourClosingModals = false

/** True while Continue, Skip, Back, or finishing the tour is closing open modals. */
export function isTourClosingModals(): boolean {
  return tourClosingModals
}

/** Register an open modal so the tour can close it on Continue, Skip, or Back. */
export function registerTourModalCloser(close: TourModalCloser): () => void {
  closers.add(close)
  return () => {
    closers.delete(close)
  }
}

export function closeOpenTourModals() {
  tourClosingModals = true
  try {
    for (const close of Array.from(closers)) {
      try {
        close()
      } catch {
        // A modal may already be unmounting when the tour advances.
      }
    }
  } finally {
    tourClosingModals = false
  }
}
