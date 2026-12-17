import { useEffect, useRef, useState } from 'react'
import type { SxProps, Theme } from '@mui/material/styles'
import { TextField } from '@mui/material'
import { clampMaybe } from '../../math/util'

interface Props2 {
  val: number
  label: string
  onChange: (newVal: number) => void
  min?: number
  max?: number
  numberType?: 'int' | 'float'
  variant?: 'standard' | 'outlined' | 'filled'
  onFocus?: () => void
  onBlur?: () => void
  onMouseDown?: () => void
  onClick?: () => void
  highlightOnFocus?: boolean
  title?: string
  step?: number
  disabled?: boolean
  sx?: SxProps<Theme>
}

function formatDraft(val: number, numberType: 'int' | 'float'): string {
  if (!Number.isFinite(val)) return ''
  return numberType === 'int' ? String(Math.round(val)) : String(val)
}

function parseDraft(
  draft: string,
  numberType: 'int' | 'float'
): number | null {
  const trimmed = draft.trim()
  if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return null
  }
  const parsed =
    numberType === 'int' ? parseInt(trimmed, 10) : parseFloat(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

export default function NumberField({
  val,
  label,
  onChange,
  min,
  max,
  numberType = 'int',
  variant = 'standard',
  onFocus,
  onBlur,
  onMouseDown,
  onClick,
  highlightOnFocus = false,
  title,
  step,
  disabled = false,
  sx: sxProp,
}: Props2) {
  const [draft, setDraft] = useState(() => formatDraft(val, numberType))
  const focusedRef = useRef(false)

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatDraft(val, numberType))
    }
  }, [val, numberType])

  const responsiveSx: SxProps<Theme> = {
    minWidth: 0,
    width: '100%',
    maxWidth: '100%',
  }

  const focusSx: SxProps<Theme> | undefined = highlightOnFocus
    ? {
        '& .MuiInputBase-root': {
          borderRadius: '4px',
          transition: 'background-color 120ms ease, box-shadow 120ms ease',
        },
        '& .MuiInputBase-root:hover': {
          backgroundColor: 'rgba(95, 140, 220, 0.08)',
        },
        '& .MuiInputBase-root.Mui-focused': {
          backgroundColor: 'rgba(95, 140, 220, 0.18)',
          boxShadow: '0 0 0 1px rgba(95, 140, 220, 0.45) inset',
        },
      }
    : undefined

  const mergedSx: SxProps<Theme> = [
    responsiveSx,
    ...(focusSx ? [focusSx] : []),
    ...(Array.isArray(sxProp) ? sxProp : sxProp ? [sxProp] : []),
  ]

  function commitFromDraft() {
    focusedRef.current = false
    const parsed = parseDraft(draft, numberType)
    if (parsed === null) {
      setDraft(formatDraft(val, numberType))
      onBlur?.()
      return
    }

    const next = clampMaybe(parsed, min, max)
    if (next !== val) {
      onChange(next)
    }
    setDraft(formatDraft(next, numberType))
    onBlur?.()
  }

  return (
    <TextField
      value={draft}
      label={label}
      size="small"
      variant={variant}
      disabled={disabled}
      onChange={(e) => {
        setDraft(e.target.value)
      }}
      onFocus={() => {
        focusedRef.current = true
        setDraft(formatDraft(val, numberType))
        onFocus?.()
      }}
      onBlur={commitFromDraft}
      onMouseDown={() => onMouseDown?.()}
      onClick={() => onClick?.()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          ;(event.target as HTMLInputElement).blur()
        }
      }}
      type="number"
      title={title}
      inputProps={step !== undefined ? { step } : undefined}
      sx={mergedSx}
    />
  )
}
