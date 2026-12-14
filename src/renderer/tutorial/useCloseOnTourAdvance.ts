import { useEffect, useRef } from 'react'
import { registerTourModalCloser } from './tourModalRegistry'

/** While `open`, let the interactive tour close this modal on Continue, Skip, or Back. */
export function useCloseOnTourAdvance(open: boolean, onClose?: () => void) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) {
      return
    }
    return registerTourModalCloser(() => {
      onCloseRef.current?.()
    })
  }, [open])
}
