import { app, BrowserWindow, BrowserWindowConstructorOptions, screen } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import type { Page } from '../shared/pages'

const WINDOW_STATE_DIRNAME = 'window-state'
const WINDOW_STATE_FILENAME = 'captivate-window-layout.json'
const WINDOW_STATE_VERSION = 1 as const

export interface WindowPlacement {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized?: boolean
  /** OS fullscreen (distinct from maximized). */
  isFullScreen?: boolean
}

export interface DetachedWindowPlacement extends WindowPlacement {
  page: Page
}

export interface VisualizerWindowState {
  isOpen: boolean
  placement: WindowPlacement | null
}

export interface PersistedWindowLayout {
  version: typeof WINDOW_STATE_VERSION
  main: WindowPlacement | null
  detached: DetachedWindowPlacement[]
  visualizer: VisualizerWindowState
}

export function initWindowLayout(): PersistedWindowLayout {
  return {
    version: WINDOW_STATE_VERSION,
    main: null,
    detached: [],
    visualizer: {
      isOpen: false,
      placement: null,
    },
  }
}

export function readWindowLayout(): PersistedWindowLayout {
  const defaults = initWindowLayout()
  const filePath = getWindowLayoutPath()
  if (!existsSync(filePath)) {
    return defaults
  }

  try {
    const raw = readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<PersistedWindowLayout>
    return sanitizeWindowLayout(parsed, defaults)
  } catch (_error) {
    return defaults
  }
}

export function writeWindowLayout(layout: PersistedWindowLayout): PersistedWindowLayout {
  const filePath = getWindowLayoutPath()
  mkdirSync(path.dirname(filePath), { recursive: true })
  const sanitized = sanitizeWindowLayout(layout, initWindowLayout())
  writeFileSync(filePath, JSON.stringify(sanitized, null, 2), 'utf8')
  return sanitized
}

export function getWindowLayoutPath() {
  return path.join(
    app.getPath('userData'),
    WINDOW_STATE_DIRNAME,
    WINDOW_STATE_FILENAME
  )
}

export function captureWindowPlacement(window: BrowserWindow): WindowPlacement {
  const isMaximized = window.isMaximized()
  const isFullScreen = window.isFullScreen()
  const bounds =
    isMaximized || isFullScreen ? window.getNormalBounds() : window.getBounds()
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    isMaximized,
    isFullScreen,
  }
}

/** Height of the draggable title-bar strip, in DIP. */
const TITLE_BAR_HEIGHT = 40
/** Minimum title-bar width that must stay inside a display work area. */
const TITLE_BAR_GRAB_WIDTH = 80

export function buildWindowConstructorOptions(
  placement: WindowPlacement | null | undefined,
  fallbackWidth: number,
  fallbackHeight: number
): Pick<BrowserWindowConstructorOptions, 'x' | 'y' | 'width' | 'height'> {
  const fallback = {
    width: Math.max(320, Math.round(fallbackWidth)),
    height: Math.max(240, Math.round(fallbackHeight)),
  }
  const sanitized = sanitizePlacement(placement)
  if (sanitized === null) {
    return fallback
  }

  const width = Math.max(320, Math.round(sanitized.width))
  const height = Math.max(240, Math.round(sanitized.height))
  const boundsWithPosition =
    Number.isFinite(sanitized.x) && Number.isFinite(sanitized.y)
      ? {
          x: Math.round(sanitized.x as number),
          y: Math.round(sanitized.y as number),
          width,
          height,
        }
      : null

  if (boundsWithPosition === null) {
    return { width, height }
  }

  return clampRestoredBounds(boundsWithPosition)
}

/**
 * Keep restored window bounds on a currently attached display, including
 * displays with negative origins and after a scale-factor change.
 * Electron bounds are already DIP, so work areas are compared directly.
 * The title bar is moved fully onto a visible work area so it can be dragged.
 */
function clampRestoredBounds(bounds: {
  x: number
  y: number
  width: number
  height: number
}): { x: number; y: number; width: number; height: number } {
  const displays = screen.getAllDisplays()
  const display =
    pickDisplayForTitleBar(bounds, displays) ?? screen.getPrimaryDisplay()
  const area = display.workArea

  const width = bounds.width
  const height = bounds.height
  let x = bounds.x
  let y = bounds.y

  const minY = area.y
  const maxY = area.y + Math.max(0, area.height - TITLE_BAR_HEIGHT)
  y = Math.min(maxY, Math.max(minY, y))

  const grab = Math.min(TITLE_BAR_GRAB_WIDTH, width)
  const minX = area.x - width + grab
  const maxX = area.x + area.width - grab
  if (minX <= maxX) {
    x = Math.min(maxX, Math.max(minX, x))
  } else {
    x = area.x
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
  }
}

function pickDisplayForTitleBar(
  bounds: { x: number; y: number; width: number; height: number },
  displays: Electron.Display[]
): Electron.Display | null {
  let best: Electron.Display | null = null
  let bestScore = 0
  for (const display of displays) {
    const area = display.workArea
    const overlapW = overlapLength(
      bounds.x,
      bounds.x + bounds.width,
      area.x,
      area.x + area.width
    )
    const overlapH = overlapLength(
      bounds.y,
      bounds.y + TITLE_BAR_HEIGHT,
      area.y,
      area.y + area.height
    )
    const score = overlapW * overlapH
    if (score > bestScore) {
      bestScore = score
      best = display
    }
  }
  if (best !== null) {
    return best
  }

  const matched = screen.getDisplayMatching(bounds)
  if (displays.some((display) => display.id === matched.id)) {
    return matched
  }
  return displays[0] ?? null
}

function overlapLength(
  a0: number,
  a1: number,
  b0: number,
  b1: number
): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))
}

function sanitizeWindowLayout(
  input: Partial<PersistedWindowLayout>,
  defaults: PersistedWindowLayout
): PersistedWindowLayout {
  const detached = Array.isArray(input.detached)
    ? input.detached
        .map((entry) => sanitizeDetachedPlacement(entry))
        .filter((entry): entry is DetachedWindowPlacement => entry !== null)
    : []

  const visualizerInput = input.visualizer ?? defaults.visualizer
  const visualizer: VisualizerWindowState = {
    isOpen: Boolean(visualizerInput?.isOpen),
    placement: sanitizePlacement(visualizerInput?.placement ?? null),
  }

  return {
    version: WINDOW_STATE_VERSION,
    main: sanitizePlacement(input.main),
    detached,
    visualizer,
  }
}

function sanitizeDetachedPlacement(value: unknown): DetachedWindowPlacement | null {
  if (!isObject(value)) {
    return null
  }
  const page = typeof value.page === 'string' ? (value.page as Page) : null
  if (page === null || !isKnownPage(page)) {
    return null
  }
  const placement = sanitizePlacement(value)
  if (placement === null) {
    return null
  }
  return {
    ...placement,
    page,
  }
}

function sanitizePlacement(value: unknown): WindowPlacement | null {
  if (!isObject(value)) {
    return null
  }
  const width = Number(value.width)
  const height = Number(value.height)
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return null
  }
  const x = Number(value.x)
  const y = Number(value.y)
  return {
    width: Math.max(320, Math.round(width)),
    height: Math.max(240, Math.round(height)),
    x: Number.isFinite(x) ? Math.round(x) : undefined,
    y: Number.isFinite(y) ? Math.round(y) : undefined,
    isMaximized: Boolean(value.isMaximized),
    isFullScreen: Boolean(value.isFullScreen),
  }
}

function isKnownPage(value: Page) {
  return (
    value === 'Universe' ||
    value === 'Movers' ||
    value === 'Lighting3D' ||
    value === 'Atmospherics' ||
    value === 'Modulation' ||
    value === 'Performance' ||
    value === 'Video' ||
    value === 'VideoViewport' ||
    value === 'Streaming' ||
    value === 'Mixer' ||
    value === 'Led' ||
    value === 'LotusLantern'
  )
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
