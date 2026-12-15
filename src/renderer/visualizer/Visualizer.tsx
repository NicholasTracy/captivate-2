import {
  useRef,
  useEffect,
  useMemo,
  useState,
  useCallback,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { useDispatch } from 'react-redux'
import styled from 'styled-components'
import CastConnectedIcon from '@mui/icons-material/CastConnected'
import IconButton from '@mui/material/IconButton'
import FPS from '../visualizer/FPS'
import VisualizerManager from 'visualizer/threejs/VisualizerManager'
import { realtimeStore } from '../redux/realtimeStore'
import {
  store,
  getCleanReduxState,
  useActiveVisualScene,
  useTypedSelector,
} from '../redux/store'
import OpenVisualizerButton from 'renderer/visualizer/OpenVisualizerButton'
import VisualizerStreamingModal from './VisualizerStreamingModal'
import { setVisualProjectionMapping } from '../redux/controlSlice'
import {
  heliosSetPoints,
  onVisualizerPreviewDemand,
  sendDiagnosticsEvent,
  sendTelemetryMark,
  sendVisualizerPreviewFrame,
  sendVisualizerPreviewHello,
} from '../ipcHandler'
import type {
  ProjectionMappingConfig,
  ProjectionMappingOutput,
} from '../../visualizer/threejs/layers/LayerConfig'
import { ProjectionMappingGpuCompositor } from './ProjectionMappingGpuCompositor'
import HeliosOutputPanel, {
  type HeliosTraceConfig,
} from './HeliosOutputPanel'
import {
  placeTracePoints,
  traceVisualizerFrame,
  type TraceWarp,
} from './traceVisualizerFrame'
import {
  cssMatrix3dFromCorners,
  homographyFromCorners,
  projectNormalizedPoint,
} from '../../shared/projectionHomography'

interface VisualizerProps {
  viewportOnly?: boolean
  /** Kept for callers that already ask the preview to paint while hidden. */
  paintWhenHidden?: boolean
  /** JPEG this canvas for the other screen and the outgoing stream. */
  publishPreview?: boolean
}

type CornerIndex = 0 | 1 | 2 | 3
type OutputCorners = ProjectionMappingOutput['corners']
type NormalizedPoint = { x: number; y: number }
type NormalizedRect = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}
type DragState =
  | {
      type: 'corner'
      outputId: string
      cornerIndex: CornerIndex
    }
  | {
      type: 'edge'
      outputId: string
      edgeIndex: CornerIndex
      start: { x: number; y: number }
      initialCorners: OutputCorners
    }
  | {
      type: 'output'
      outputId: string
      start: { x: number; y: number }
      initialCorners: OutputCorners
    }
  | {
      type: 'marquee'
      start: NormalizedPoint
      end: NormalizedPoint
    }
type SelectedGrabPoint = {
  outputId: string
  cornerIndex: CornerIndex
}

const GRID_DIV = 10
const KEYSTONE_DIV = 6
const PERF_SAMPLE_MS = 2000
const LIVE_SAMPLE_MS = 5000

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

/** Keep transformed corners inside the range that saved mappings can store. */
function clampCornerCoord(value: number) {
  if (!Number.isFinite(value)) return 0
  return Math.max(-0.5, Math.min(1.5, value))
}

function snapNormalized(value: number, enabled: boolean) {
  if (!enabled) return value
  const step = 1 / GRID_DIV
  return Math.round(value / step) * step
}

function copyCorners(corners: OutputCorners): OutputCorners {
  return [
    { x: corners[0].x, y: corners[0].y },
    { x: corners[1].x, y: corners[1].y },
    { x: corners[2].x, y: corners[2].y },
    { x: corners[3].x, y: corners[3].y },
  ]
}

function mapCorners(
  corners: OutputCorners,
  mapPoint: (corner: { x: number; y: number }, index: number) => { x: number; y: number }
): OutputCorners {
  return [
    mapPoint(corners[0], 0),
    mapPoint(corners[1], 1),
    mapPoint(corners[2], 2),
    mapPoint(corners[3], 3),
  ]
}

function cornerCenter(corners: OutputCorners) {
  return {
    x: (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4,
    y: (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4,
  }
}

function rotateOutputCorners(
  corners: OutputCorners,
  degrees: number,
  width: number,
  height: number
): OutputCorners {
  const center = cornerCenter(corners)
  const cx = center.x * width
  const cy = center.y * height
  const radians = (degrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return mapCorners(corners, (corner) => {
    const x = corner.x * width - cx
    const y = corner.y * height - cy
    return {
      x: clampCornerCoord((cx + x * cos - y * sin) / Math.max(1, width)),
      y: clampCornerCoord((cy + x * sin + y * cos) / Math.max(1, height)),
    }
  })
}

function scaleOutputCorners(corners: OutputCorners, factor: number): OutputCorners {
  const center = cornerCenter(corners)
  return mapCorners(corners, (corner) => ({
    x: clampCornerCoord(center.x + (corner.x - center.x) * factor),
    y: clampCornerCoord(center.y + (corner.y - center.y) * factor),
  }))
}

/** Reflect the surface across the canvas center and keep the image orientation. */
function mirrorOutputCorners(corners: OutputCorners, axis: 'horizontal' | 'vertical'): OutputCorners {
  if (axis === 'horizontal') {
    const mirrored = mapCorners(corners, (corner) => ({
      x: clampCornerCoord(1 - corner.x),
      y: corner.y,
    }))
    return [mirrored[1], mirrored[0], mirrored[3], mirrored[2]]
  }
  const mirrored = mapCorners(corners, (corner) => ({
    x: corner.x,
    y: clampCornerCoord(1 - corner.y),
  }))
  return [mirrored[3], mirrored[2], mirrored[1], mirrored[0]]
}

/** Reverse the image on the current surface outline. */
function flipOutputCorners(corners: OutputCorners, axis: 'horizontal' | 'vertical'): OutputCorners {
  if (axis === 'horizontal') {
    return copyCorners([corners[1], corners[0], corners[3], corners[2]])
  }
  return copyCorners([corners[3], corners[2], corners[1], corners[0]])
}

function resetOutputTransform(output: ProjectionMappingOutput): ProjectionMappingOutput {
  return {
    ...output,
    sourceRect: { x: 0, y: 0, width: 1, height: 1 },
    corners: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  }
}

const EDGE_CORNERS: Array<[CornerIndex, CornerIndex]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
]

function sanitizeOutput(output: ProjectionMappingOutput): ProjectionMappingOutput {
  const x = clamp01(output.sourceRect.x)
  const y = clamp01(output.sourceRect.y)
  const width = Math.max(0.001, Math.min(1 - x, output.sourceRect.width || 1))
  const height = Math.max(0.001, Math.min(1 - y, output.sourceRect.height || 1))
  return {
    ...output,
    enabled: output.enabled !== false,
    sourceRect: { x, y, width, height },
    corners: [
      { x: clampCornerCoord(output.corners[0].x), y: clampCornerCoord(output.corners[0].y) },
      { x: clampCornerCoord(output.corners[1].x), y: clampCornerCoord(output.corners[1].y) },
      { x: clampCornerCoord(output.corners[2].x), y: clampCornerCoord(output.corners[2].y) },
      { x: clampCornerCoord(output.corners[3].x), y: clampCornerCoord(output.corners[3].y) },
    ],
  }
}

function sanitizeProjectionMapping(config: ProjectionMappingConfig): ProjectionMappingConfig {
  const outputs = (config.outputs ?? [])
    .map((output) => sanitizeOutput(output))
    .filter((output) => output.enabled)
  const fallback: ProjectionMappingOutput = {
    id: 'pm-out-1',
    name: 'Output 1',
    enabled: true,
    sourceRect: { x: 0, y: 0, width: 1, height: 1 },
    corners: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
  }
  const safe = outputs.length > 0 ? outputs : [fallback]
  const activeOutputId =
    typeof config.activeOutputId === 'string' && safe.some((s) => s.id === config.activeOutputId)
      ? config.activeOutputId
      : safe[0].id
  return {
    enabled: config.enabled === true,
    showAlignmentGrid: config.showAlignmentGrid !== false,
    showKeystoneGrid: config.showKeystoneGrid !== false,
    showSelectedOutputGrid: config.showSelectedOutputGrid === true,
    activeOutputId,
    outputs: safe,
  }
}

function pointToRect(start: NormalizedPoint, end: NormalizedPoint): NormalizedRect {
  return {
    minX: Math.min(start.x, end.x),
    minY: Math.min(start.y, end.y),
    maxX: Math.max(start.x, end.x),
    maxY: Math.max(start.y, end.y),
  }
}

function outputBounds(output: ProjectionMappingOutput): NormalizedRect {
  return output.corners.reduce(
    (acc, corner) => ({
      minX: Math.min(acc.minX, corner.x),
      minY: Math.min(acc.minY, corner.y),
      maxX: Math.max(acc.maxX, corner.x),
      maxY: Math.max(acc.maxY, corner.y),
    }),
    {
      minX: Number.POSITIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
      maxX: Number.NEGATIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
    }
  )
}

function rectsIntersect(a: NormalizedRect, b: NormalizedRect): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY
}

function pointInPolygon(
  point: NormalizedPoint,
  corners: ProjectionMappingOutput['corners']
): boolean {
  let inside = false
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const xi = corners[i].x
    const yi = corners[i].y
    const xj = corners[j].x
    const yj = corners[j].y
    const intersects =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function cloneProjectionMapping(config: ProjectionMappingConfig): ProjectionMappingConfig {
  return {
    enabled: config.enabled,
    showAlignmentGrid: config.showAlignmentGrid,
    showKeystoneGrid: config.showKeystoneGrid,
    showSelectedOutputGrid: config.showSelectedOutputGrid,
    activeOutputId: config.activeOutputId,
    outputs: config.outputs.map((output) => ({
      ...output,
      sourceRect: { ...output.sourceRect },
      corners: [
        { ...output.corners[0] },
        { ...output.corners[1] },
        { ...output.corners[2] },
        { ...output.corners[3] },
      ],
    })),
  }
}

function makeOutputId() {
  return `pm-out-${Math.random().toString(36).slice(2, 8)}`
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

function bilinear(corners: ProjectionMappingOutput['corners'], u: number, v: number) {
  const topX = lerp(corners[0].x, corners[1].x, u)
  const topY = lerp(corners[0].y, corners[1].y, u)
  const botX = lerp(corners[3].x, corners[2].x, u)
  const botY = lerp(corners[3].y, corners[2].y, u)
  return { x: lerp(topX, botX, v), y: lerp(topY, botY, v) }
}

function outputBufferSize(aspectRatio: string | undefined) {
  const wide = aspectRatio !== '4:3'
  const width = wide ? 1920 : 1440
  let height = Math.round(width / (wide ? 16 / 9 : 4 / 3))
  if (height % 2 !== 0) height -= 1
  return { width, height: Math.max(2, height) }
}

const PUBLISH_GRID = 16

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  s0: { x: number; y: number },
  s1: { x: number; y: number },
  s2: { x: number; y: number },
  d0: { x: number; y: number },
  d1: { x: number; y: number },
  d2: { x: number; y: number }
) {
  const denom =
    s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y)
  if (Math.abs(denom) < 1e-4) return
  const a = (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / denom
  const b = (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / denom
  const c =
    (d0.x * (s1.x * s2.y - s2.x * s1.y) +
      d1.x * (s2.x * s0.y - s0.x * s2.y) +
      d2.x * (s0.x * s1.y - s1.x * s0.y)) /
    denom
  const d = (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / denom
  const e = (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / denom
  const f =
    (d0.y * (s1.x * s2.y - s2.x * s1.y) +
      d1.y * (s2.x * s0.y - s0.x * s2.y) +
      d2.y * (s0.x * s1.y - s1.x * s0.y)) /
    denom
  const minX = Math.max(0, Math.floor(Math.min(s0.x, s1.x, s2.x)))
  const minY = Math.max(0, Math.floor(Math.min(s0.y, s1.y, s2.y)))
  const maxX = Math.ceil(Math.max(s0.x, s1.x, s2.x))
  const maxY = Math.ceil(Math.max(s0.y, s1.y, s2.y))
  const sw = Math.max(1, maxX - minX)
  const sh = Math.max(1, maxY - minY)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(d0.x, d0.y)
  ctx.lineTo(d1.x, d1.y)
  ctx.lineTo(d2.x, d2.y)
  ctx.closePath()
  ctx.clip()
  ctx.setTransform(a, d, b, e, c, f)
  ctx.drawImage(source, minX, minY, sw, sh, minX, minY, sw, sh)
  ctx.restore()
}

function drawMappedPreview(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  outputs: ProjectionMappingOutput[],
  destWidth: number,
  destHeight: number
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, destWidth, destHeight)
  for (const output of outputs) {
    if (!output.enabled) continue
    const sr = output.sourceRect
    const originX = sr.x * source.width
    const originY = sr.y * source.height
    const spanX = Math.max(1, sr.width * source.width)
    const spanY = Math.max(1, sr.height * source.height)
    for (let row = 0; row < PUBLISH_GRID; row++) {
      for (let col = 0; col < PUBLISH_GRID; col++) {
        const u0 = col / PUBLISH_GRID
        const u1 = (col + 1) / PUBLISH_GRID
        const v0 = row / PUBLISH_GRID
        const v1 = (row + 1) / PUBLISH_GRID
        const s00 = { x: originX + u0 * spanX, y: originY + v0 * spanY }
        const s10 = { x: originX + u1 * spanX, y: originY + v0 * spanY }
        const s11 = { x: originX + u1 * spanX, y: originY + v1 * spanY }
        const s01 = { x: originX + u0 * spanX, y: originY + v1 * spanY }
        const d00 = bilinear(output.corners, u0, v0)
        const d10 = bilinear(output.corners, u1, v0)
        const d11 = bilinear(output.corners, u1, v1)
        const d01 = bilinear(output.corners, u0, v1)
        const p = (point: { x: number; y: number }) => ({
          x: point.x * destWidth,
          y: point.y * destHeight,
        })
        drawTexturedTriangle(ctx, source, s00, s10, s11, p(d00), p(d10), p(d11))
        drawTexturedTriangle(ctx, source, s00, s11, s01, p(d00), p(d11), p(d01))
      }
    }
  }
}

function split2x2(output: ProjectionMappingOutput): ProjectionMappingOutput[] {
  const next: ProjectionMappingOutput[] = []
  const halfW = output.sourceRect.width * 0.5
  const halfH = output.sourceRect.height * 0.5
  const warp = homographyFromCorners(output.corners)
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const u0 = col * 0.5
      const u1 = (col + 1) * 0.5
      const v0 = row * 0.5
      const v1 = (row + 1) * 0.5
      next.push({
        id: `pm-out-${Math.random().toString(36).slice(2, 8)}`,
        name: `${output.name} ${row * 2 + col + 1}`,
        enabled: true,
        sourceRect: {
          x: output.sourceRect.x + col * halfW,
          y: output.sourceRect.y + row * halfH,
          width: halfW,
          height: halfH,
        },
        corners: [
          projectNormalizedPoint(warp, output.corners, u0, v0),
          projectNormalizedPoint(warp, output.corners, u1, v0),
          projectNormalizedPoint(warp, output.corners, u1, v1),
          projectNormalizedPoint(warp, output.corners, u0, v1),
        ],
      })
    }
  }
  return next
}

/** Laser output UI stays off until a later patch. */
const showLaserOutput = false

function MappingRibbonTool({
  active = false,
  title,
  label,
  onClick,
  children,
}: {
  active?: boolean
  title: string
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <RibbonToolButton
      type="button"
      $active={active}
      title={title}
      onClick={onClick}
      data-mapping-tool="true"
    >
      <RibbonToolIcon aria-hidden="true">
        <svg
          viewBox="0 0 16 16"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="square"
          strokeLinejoin="miter"
        >
          {children}
        </svg>
      </RibbonToolIcon>
      <RibbonToolLabel>{label}</RibbonToolLabel>
    </RibbonToolButton>
  )
}

export default function Visualizer({
  viewportOnly = false,
  publishPreview = false,
}: VisualizerProps) {
  const dispatch = useDispatch()
  const visualizerDiv = useRef<null | HTMLDivElement>(null)
  const viewportFrameRef = useRef<null | HTMLDivElement>(null)
  const sourceHostRef = useRef<null | HTMLDivElement>(null)
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null)
  /** 2D copy of the visualizer frame, taken in the same turn as the WebGL render. */
  const frameSnapshotRef = useRef<HTMLCanvasElement | null>(null)
  const traceConfigRef = useRef<HeliosTraceConfig>({
    enabled: false,
    effect: 'edges',
    armed: false,
  })
  const traceWarpRef = useRef<TraceWarp | null>(null)
  const onTraceConfig = useCallback((config: HeliosTraceConfig) => {
    traceConfigRef.current = config
  }, [])
  const outputCanvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({})
  const mappingGpuCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const mappingGpuRef = useRef<ProjectionMappingGpuCompositor | null>(null)
  const [gpuMappingActive, setGpuMappingActive] = useState(false)
  const dt = useRef<number>(60)
  const publishPreviewRef = useRef(publishPreview)
  publishPreviewRef.current = publishPreview
  const previewDemandRef = useRef(false)
  const applyOutputSizeRef = useRef<(() => void) | null>(null)
  const cleanStateRef = useRef(getCleanReduxState(store.getState()))
  const realtimeStateRef = useRef(realtimeStore.getState())
  const framePayloadRef = useRef<{
    rt: ReturnType<typeof realtimeStore.getState>
    state: ReturnType<typeof getCleanReduxState>
  }>({
    rt: realtimeStore.getState(),
    state: getCleanReduxState(store.getState()),
  })
  const lastFpsCommitRef = useRef(0)
  const perfSampleRef = useRef({
    lastPerfSampleMs: 0,
    lastLiveSampleMs: 0,
    fpsEma: 60,
    updateMsEma: 3,
    heapMbLast: 0,
    geometryLast: 0,
    textureLast: 0,
    growthWarnCooldownUntilMs: 0,
  })
  const [streamingOpen, setStreamingOpen] = useState(false)
  const [viewportSize, setViewportSize] = useState({ width: 1600, height: 900 })
  const [fpsDt, setFpsDt] = useState(16.67)
  const [mappingMessage, setMappingMessage] = useState('')
  const [boxSelectEnabled, setBoxSelectEnabled] = useState(false)
  const [snapToGrid, setSnapToGrid] = useState(false)
  const snapToGridRef = useRef(false)
  snapToGridRef.current = snapToGrid
  const [showMappingHandles, setShowMappingHandles] = useState(true)
  const mappingRibbonRef = useRef<HTMLDivElement | null>(null)
  const [mappingRibbonHeight, setMappingRibbonHeight] = useState(0)
  const [selectedOutputIds, setSelectedOutputIds] = useState<string[]>([])
  const [selectedGrabPoint, setSelectedGrabPoint] = useState<SelectedGrabPoint | null>(null)
  const [marqueeRect, setMarqueeRect] = useState<NormalizedRect | null>(null)
  const visualSceneConfig = useActiveVisualScene((scene) => scene.config)
  const aspectRatioRef = useRef(visualSceneConfig.previewAspectRatio)
  aspectRatioRef.current = visualSceneConfig.previewAspectRatio
  const visualProjectionMapping = useTypedSelector(
    (state) => state.control.present.visual.projectionMapping
  )
  const projectionMapping = useMemo(
    () =>
      sanitizeProjectionMapping(
        visualProjectionMapping ?? {
          enabled: false,
          showAlignmentGrid: true,
          showKeystoneGrid: true,
          showSelectedOutputGrid: false,
          activeOutputId: null,
          outputs: [],
        }
      ),
    [visualProjectionMapping]
  )
  const projectionMappingSignature = useMemo(
    () => JSON.stringify(projectionMapping),
    [projectionMapping]
  )
  const [mappingDraft, setMappingDraft] = useState<ProjectionMappingConfig>(projectionMapping)
  const mappingDraftRef = useRef<ProjectionMappingConfig>(projectionMapping)
  const mappingClipboardRef = useRef<ProjectionMappingConfig | null>(null)
  const messageTimeoutRef = useRef<number | null>(null)
  const dragStateRef = useRef<DragState | null>(null)

  const activeOutput = useMemo(() => {
    return (
      mappingDraft.outputs.find((output) => output.id === mappingDraft.activeOutputId) ??
      mappingDraft.outputs[0] ??
      null
    )
  }, [mappingDraft.activeOutputId, mappingDraft.outputs])

  traceWarpRef.current =
    mappingDraft.enabled && activeOutput
      ? {
          corners: activeOutput.corners,
          sourceRect: activeOutput.sourceRect,
        }
      : null

  useEffect(() => {
    setSelectedOutputIds((current) => {
      const valid = current.filter((id) =>
        mappingDraft.outputs.some((output) => output.id === id)
      )
      if (valid.length > 0) {
        return valid
      }
      return activeOutput ? [activeOutput.id] : []
    })
  }, [activeOutput, mappingDraft.outputs])

  useEffect(() => {
    setSelectedGrabPoint((current) => {
      if (!current) return null
      const exists = mappingDraft.outputs.some(
        (output) => output.id === current.outputId
      )
      if (!exists) return null
      if (current.cornerIndex < 0 || current.cornerIndex > 3) return null
      return current
    })
  }, [mappingDraft.outputs])

  useEffect(() => {
    if (!selectedGrabPoint || !activeOutput) return
    if (selectedGrabPoint.outputId !== activeOutput.id) {
      setSelectedGrabPoint(null)
    }
  }, [activeOutput, selectedGrabPoint])

  useEffect(() => {
    cleanStateRef.current = getCleanReduxState(store.getState())
    realtimeStateRef.current = realtimeStore.getState()
    framePayloadRef.current = {
      rt: realtimeStateRef.current,
      state: cleanStateRef.current,
    }
    const unsubscribeRedux = store.subscribe(() => {
      cleanStateRef.current = getCleanReduxState(store.getState())
      framePayloadRef.current = {
        rt: realtimeStateRef.current,
        state: cleanStateRef.current,
      }
    })
    const unsubscribeRealtime = realtimeStore.subscribe(() => {
      realtimeStateRef.current = realtimeStore.getState()
      framePayloadRef.current = {
        rt: realtimeStateRef.current,
        state: cleanStateRef.current,
      }
    })
    return () => {
      unsubscribeRedux()
      unsubscribeRealtime()
    }
  }, [])

  const patchProjectionMapping = useCallback(
    (
      patch:
        | Partial<ProjectionMappingConfig>
        | ((current: ProjectionMappingConfig) => Partial<ProjectionMappingConfig>)
    ) => {
      const latestVisual = cleanStateRef.current.control.visual
      const persisted = sanitizeProjectionMapping(
        latestVisual.projectionMapping ?? visualProjectionMapping
      )
      const draft = sanitizeProjectionMapping(mappingDraftRef.current)
      const partial = typeof patch === 'function' ? patch(draft) : patch
      const next = sanitizeProjectionMapping({ ...draft, ...partial })
      const same = JSON.stringify(persisted) === JSON.stringify(next)
      if (same) {
        setMappingDraft(next)
        mappingDraftRef.current = next
        return
      }
      dispatch(setVisualProjectionMapping(cloneProjectionMapping(next)))
      setMappingDraft(next)
      mappingDraftRef.current = next
    },
    [dispatch, visualProjectionMapping]
  )

  const postMappingMessage = useCallback((message: string) => {
    setMappingMessage(message)
    if (messageTimeoutRef.current !== null) {
      window.clearTimeout(messageTimeoutRef.current)
    }
    messageTimeoutRef.current = window.setTimeout(() => {
      setMappingMessage('')
      messageTimeoutRef.current = null
    }, 1800)
  }, [])

  useEffect(() => {
    if (dragStateRef.current !== null) return
    setMappingDraft((current) =>
      JSON.stringify(current) === projectionMappingSignature
        ? current
        : projectionMapping
    )
    if (JSON.stringify(mappingDraftRef.current) !== projectionMappingSignature) {
      mappingDraftRef.current = projectionMapping
    }
  }, [projectionMapping, projectionMappingSignature])

  useEffect(() => {
    const validIds = new Set(mappingDraft.outputs.map((output) => output.id))
    Object.keys(outputCanvasRefs.current).forEach((id) => {
      if (!validIds.has(id)) {
        delete outputCanvasRefs.current[id]
      }
    })
  }, [mappingDraft.outputs])

  useEffect(() => {
    if (boxSelectEnabled) return
    setMarqueeRect(null)
    if (dragStateRef.current?.type === 'marquee') {
      dragStateRef.current = null
    }
  }, [boxSelectEnabled])

  useEffect(() => {
    return () => {
      if (messageTimeoutRef.current !== null) {
        window.clearTimeout(messageTimeoutRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragStateRef.current
      const frame = viewportFrameRef.current
      if (drag === null || frame === null) return
      const rect = frame.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      if (drag.type === 'marquee') {
        const end = {
          x: clamp01((event.clientX - rect.left) / rect.width),
          y: clamp01((event.clientY - rect.top) / rect.height),
        }
        const nextDrag: DragState = {
          type: 'marquee',
          start: drag.start,
          end,
        }
        dragStateRef.current = nextDrag
        setMarqueeRect(pointToRect(drag.start, end))
        return
      }
      setMappingDraft((current) => {
        const next = cloneProjectionMapping(current)
        const index = next.outputs.findIndex((output) => output.id === drag.outputId)
        if (index < 0) return current
        if (drag.type === 'corner') {
          const nextCorner = {
            x: clampCornerCoord(
              snapNormalized(
                clamp01((event.clientX - rect.left) / rect.width),
                snapToGridRef.current
              )
            ),
            y: clampCornerCoord(
              snapNormalized(
                clamp01((event.clientY - rect.top) / rect.height),
                snapToGridRef.current
              )
            ),
          }
          next.outputs[index].corners[drag.cornerIndex] = nextCorner
        } else if (drag.type === 'edge') {
          const pointer = {
            x: clamp01((event.clientX - rect.left) / rect.width),
            y: clamp01((event.clientY - rect.top) / rect.height),
          }
          let deltaX = pointer.x - drag.start.x
          let deltaY = pointer.y - drag.start.y
          const pair = EDGE_CORNERS[drag.edgeIndex] ?? EDGE_CORNERS[0]
          const moved = copyCorners(drag.initialCorners)
          const first = pair[0]
          const second = pair[1]
          if (snapToGridRef.current) {
            const snappedX = snapNormalized(moved[first].x + deltaX, true)
            const snappedY = snapNormalized(moved[first].y + deltaY, true)
            deltaX = snappedX - moved[first].x
            deltaY = snappedY - moved[first].y
          }
          moved[first] = {
            x: clampCornerCoord(moved[first].x + deltaX),
            y: clampCornerCoord(moved[first].y + deltaY),
          }
          moved[second] = {
            x: clampCornerCoord(moved[second].x + deltaX),
            y: clampCornerCoord(moved[second].y + deltaY),
          }
          next.outputs[index].corners = moved
        } else {
          const pointer = {
            x: clamp01((event.clientX - rect.left) / rect.width),
            y: clamp01((event.clientY - rect.top) / rect.height),
          }
          const deltaXRaw = pointer.x - drag.start.x
          const deltaYRaw = pointer.y - drag.start.y
          const minX = Math.min(...drag.initialCorners.map((corner) => corner.x))
          const maxX = Math.max(...drag.initialCorners.map((corner) => corner.x))
          const minY = Math.min(...drag.initialCorners.map((corner) => corner.y))
          const maxY = Math.max(...drag.initialCorners.map((corner) => corner.y))
          let deltaX = Math.max(-minX, Math.min(1 - maxX, deltaXRaw))
          let deltaY = Math.max(-minY, Math.min(1 - maxY, deltaYRaw))
          if (snapToGridRef.current) {
            deltaX = snapNormalized(minX + deltaX, true) - minX
            deltaY = snapNormalized(minY + deltaY, true) - minY
            deltaX = Math.max(-minX, Math.min(1 - maxX, deltaX))
            deltaY = Math.max(-minY, Math.min(1 - maxY, deltaY))
          }
          next.outputs[index].corners = drag.initialCorners.map((corner) => ({
            x: clampCornerCoord(corner.x + deltaX),
            y: clampCornerCoord(corner.y + deltaY),
          })) as OutputCorners
        }
        const sanitized = sanitizeProjectionMapping(next)
        mappingDraftRef.current = sanitized
        return sanitized
      })
    }
    const onPointerUp = () => {
      const drag = dragStateRef.current
      if (drag === null) return
      if (drag.type === 'marquee') {
        const selectionRect = pointToRect(drag.start, drag.end)
        const ids = mappingDraftRef.current.outputs
          .filter((output) => rectsIntersect(outputBounds(output), selectionRect))
          .map((output) => output.id)
        setSelectedOutputIds(ids)
        setSelectedGrabPoint(null)
        setMarqueeRect(null)
        if (ids.length > 0) {
          patchProjectionMapping({ activeOutputId: ids[0] })
          postMappingMessage(
            ids.length === 1
              ? '1 output selected'
              : `${ids.length} outputs selected`
          )
        } else {
          postMappingMessage('No outputs in selection')
        }
        dragStateRef.current = null
        return
      }
      dragStateRef.current = null
      patchProjectionMapping(() => mappingDraftRef.current)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [patchProjectionMapping, postMappingMessage])

  const startCornerDrag = useCallback(
    (
      outputId: string,
      cornerIndex: CornerIndex,
      event: ReactPointerEvent<HTMLButtonElement>
    ) => {
      if (!mappingDraft.enabled) return
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      setSelectedOutputIds([outputId])
      setSelectedGrabPoint({ outputId, cornerIndex })
      dragStateRef.current = { type: 'corner', outputId, cornerIndex }
    },
    [mappingDraft.enabled]
  )

  const startEdgeDrag = useCallback(
    (
      outputId: string,
      edgeIndex: CornerIndex,
      event: ReactPointerEvent<HTMLButtonElement>
    ) => {
      if (!mappingDraft.enabled) return
      if (event.button !== 0) return
      const frame = viewportFrameRef.current
      if (frame === null) return
      const rect = frame.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const output = mappingDraftRef.current.outputs.find((item) => item.id === outputId)
      if (!output) return
      event.preventDefault()
      event.stopPropagation()
      setSelectedOutputIds([outputId])
      setSelectedGrabPoint(null)
      dragStateRef.current = {
        type: 'edge',
        outputId,
        edgeIndex,
        start: {
          x: clamp01((event.clientX - rect.left) / rect.width),
          y: clamp01((event.clientY - rect.top) / rect.height),
        },
        initialCorners: copyCorners(output.corners),
      }
    },
    [mappingDraft.enabled]
  )

  const startMarqueeSelection = useCallback(
    (
      event:
        | ReactPointerEvent<SVGSVGElement>
        | ReactPointerEvent<SVGPolygonElement>
    ) => {
      if (!mappingDraft.enabled || !boxSelectEnabled) return
      if (event.button !== 0) return
      const frame = viewportFrameRef.current
      if (frame === null) return
      const rect = frame.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      event.preventDefault()
      event.stopPropagation()
      setSelectedGrabPoint(null)
      const start = {
        x: clamp01((event.clientX - rect.left) / rect.width),
        y: clamp01((event.clientY - rect.top) / rect.height),
      }
      dragStateRef.current = {
        type: 'marquee',
        start,
        end: start,
      }
      setMarqueeRect(pointToRect(start, start))
    },
    [boxSelectEnabled, mappingDraft.enabled]
  )

  const startOutputDrag = useCallback(
    (
      output: ProjectionMappingOutput,
      event: ReactPointerEvent<SVGPolygonElement>
    ) => {
      if (!mappingDraft.enabled) return
      if (event.button !== 0) return
      if (boxSelectEnabled) {
        startMarqueeSelection(event)
        return
      }
      const frame = viewportFrameRef.current
      if (frame === null) return
      const rect = frame.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setSelectedOutputIds([output.id])
      setSelectedGrabPoint(null)
      const pointer = {
        x: clamp01((event.clientX - rect.left) / rect.width),
        y: clamp01((event.clientY - rect.top) / rect.height),
      }
      dragStateRef.current = {
        type: 'output',
        outputId: output.id,
        start: pointer,
        initialCorners: output.corners.map((corner) => ({
          x: corner.x,
          y: corner.y,
        })) as OutputCorners,
      }
      patchProjectionMapping({ activeOutputId: output.id })
    },
    [
      boxSelectEnabled,
      mappingDraft.enabled,
      patchProjectionMapping,
      startMarqueeSelection,
    ]
  )

  const onOverlayPointerDown = useCallback(
    (event: ReactPointerEvent<SVGSVGElement>) => {
      if (!mappingDraft.enabled || event.button !== 0) return
      if (boxSelectEnabled) {
        startMarqueeSelection(event)
        return
      }
      const frame = viewportFrameRef.current
      if (frame === null) return
      const rect = frame.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const pointer = {
        x: clamp01((event.clientX - rect.left) / rect.width),
        y: clamp01((event.clientY - rect.top) / rect.height),
      }
      // Prefer currently selected outputs first, then remaining outputs.
      const ordered = [
        ...mappingDraft.outputs.filter((output) =>
          selectedOutputIds.includes(output.id)
        ),
        ...mappingDraft.outputs.filter(
          (output) => !selectedOutputIds.includes(output.id)
        ),
      ].reverse()
      const hit = ordered.find((output) => pointInPolygon(pointer, output.corners))
      if (hit) {
        event.preventDefault()
        event.stopPropagation()
        setSelectedOutputIds([hit.id])
        setSelectedGrabPoint(null)
        dragStateRef.current = {
          type: 'output',
          outputId: hit.id,
          start: pointer,
          initialCorners: hit.corners.map((corner) => ({
            x: corner.x,
            y: corner.y,
          })) as OutputCorners,
        }
        patchProjectionMapping({ activeOutputId: hit.id })
      }
    },
    [
      boxSelectEnabled,
      mappingDraft.enabled,
      mappingDraft.outputs,
      patchProjectionMapping,
      selectedOutputIds,
      startMarqueeSelection,
    ]
  )

  useEffect(() => {
    const onEditorKey = (event: KeyboardEvent) => {
      if (!mappingDraft.enabled || viewportOnly) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return
      }
      const selection =
        selectedOutputIds.length > 0
          ? selectedOutputIds
          : activeOutput
          ? [activeOutput.id]
          : []
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selection.length <= 0) return
        if (mappingDraft.outputs.length <= selection.length) {
          event.preventDefault()
          postMappingMessage('At least one output is required')
          return
        }
        event.preventDefault()
        patchProjectionMapping((cur) => {
          const nextOutputs = cur.outputs.filter((o) => !selection.includes(o.id))
          if (nextOutputs.length <= 0) {
            return {}
          }
          return { activeOutputId: nextOutputs[0]?.id ?? null, outputs: nextOutputs }
        })
        setSelectedOutputIds([])
        setSelectedGrabPoint(null)
        postMappingMessage(
          selection.length === 1
            ? 'Output deleted'
            : `${selection.length} outputs deleted`
        )
        return
      }
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown'
      ) {
        event.preventDefault()
        const stepPixels = event.shiftKey ? 8 : 1
        const dxPixels =
          event.key === 'ArrowLeft'
            ? -stepPixels
            : event.key === 'ArrowRight'
            ? stepPixels
            : 0
        const dyPixels =
          event.key === 'ArrowUp'
            ? -stepPixels
            : event.key === 'ArrowDown'
            ? stepPixels
            : 0
        const dx = dxPixels / Math.max(1, viewportSize.width)
        const dy = dyPixels / Math.max(1, viewportSize.height)
        if (selectedGrabPoint !== null) {
          patchProjectionMapping((cur) => {
            const outputIndex = cur.outputs.findIndex(
              (output) => output.id === selectedGrabPoint.outputId
            )
            if (outputIndex < 0) return {}
            const output = cur.outputs[outputIndex]
            const corner = output.corners[selectedGrabPoint.cornerIndex]
            if (!corner) return {}
            const nextCorner = {
              x: clamp01(corner.x + dx),
              y: clamp01(corner.y + dy),
            }
            if (
              Math.abs(nextCorner.x - corner.x) < 1e-8 &&
              Math.abs(nextCorner.y - corner.y) < 1e-8
            ) {
              return {}
            }
            const outputs = [...cur.outputs]
            outputs[outputIndex] = {
              ...output,
              corners: output.corners.map((value, index) =>
                index === selectedGrabPoint.cornerIndex ? nextCorner : value
              ) as OutputCorners,
            }
            return { outputs }
          })
          return
        }
        if (selection.length <= 0) return
        patchProjectionMapping((cur) => {
          const selectedSet = new Set(selection)
          const selectedOutputs = cur.outputs.filter((o) => selectedSet.has(o.id))
          if (selectedOutputs.length <= 0) return {}
          const allCorners = selectedOutputs.flatMap((output) => output.corners)
          const minX = Math.min(...allCorners.map((corner) => corner.x))
          const maxX = Math.max(...allCorners.map((corner) => corner.x))
          const minY = Math.min(...allCorners.map((corner) => corner.y))
          const maxY = Math.max(...allCorners.map((corner) => corner.y))
          const clampedDx = Math.max(-minX, Math.min(1 - maxX, dx))
          const clampedDy = Math.max(-minY, Math.min(1 - maxY, dy))
          if (Math.abs(clampedDx) < 1e-8 && Math.abs(clampedDy) < 1e-8) {
            return {}
          }
          const outputs = cur.outputs.map((output) => {
            if (!selectedSet.has(output.id)) return output
            return {
              ...output,
              corners: output.corners.map((corner) => ({
                x: clamp01(corner.x + clampedDx),
                y: clamp01(corner.y + clampedDy),
              })) as OutputCorners,
            }
          })
          return { outputs }
        })
      }
    }
    window.addEventListener('keydown', onEditorKey)
    return () => window.removeEventListener('keydown', onEditorKey)
  }, [
    activeOutput,
    mappingDraft.enabled,
    mappingDraft.outputs.length,
    patchProjectionMapping,
    postMappingMessage,
    selectedGrabPoint,
    selectedOutputIds,
    viewportSize.height,
    viewportSize.width,
    viewportOnly,
  ])

  useEffect(() => {
    const node = mappingRibbonRef.current
    if (!mappingDraft.enabled || viewportOnly || node === null) {
      setMappingRibbonHeight(0)
      return
    }
    const update = () => {
      setMappingRibbonHeight(node.offsetHeight)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [mappingDraft.enabled, viewportOnly])

  const transformSelectedOutputs = useCallback(
    (mutate: (output: ProjectionMappingOutput) => ProjectionMappingOutput, message: string) => {
      const selection =
        selectedOutputIds.length > 0
          ? selectedOutputIds
          : activeOutput
          ? [activeOutput.id]
          : []
      if (selection.length <= 0) return
      const selected = new Set(selection)
      patchProjectionMapping((cur) => ({
        outputs: cur.outputs.map((output) => (selected.has(output.id) ? mutate(output) : output)),
      }))
      postMappingMessage(message)
    },
    [activeOutput, patchProjectionMapping, postMappingMessage, selectedOutputIds]
  )

  useEffect(() => {
    const host = visualizerDiv.current
    if (host === null) return
    const targetAspect = visualSceneConfig.previewAspectRatio === '4:3' ? 4 / 3 : 16 / 9
    const updateViewport = () => {
      const width = host.clientWidth
      const height = Math.max(0, host.clientHeight - mappingRibbonHeight)
      if (width <= 0 || height <= 0) return
      let nextWidth = width
      let nextHeight = Math.round(nextWidth / targetAspect)
      if (nextHeight > height) {
        nextHeight = height
        nextWidth = Math.round(nextHeight * targetAspect)
      }
      setViewportSize((current) =>
        current.width === nextWidth && current.height === nextHeight
          ? current
          : { width: nextWidth, height: nextHeight }
      )
    }
    const observer = new ResizeObserver(updateViewport)
    observer.observe(host)
    updateViewport()
    return () => observer.disconnect()
  }, [mappingRibbonHeight, visualSceneConfig.previewAspectRatio])

  useEffect(() => {
    const maxFrameMs = 1000 / 60
    let lastUpdateTime: number | null = null
    let frameHandle: number | null = null
    let disposed = false
    const host = sourceHostRef.current
    if (host === null) return
    const vm = new VisualizerManager({ preserveDrawingBuffer: true })
    vm.setPixelRatio(1)
    const sourceCanvas = vm.getElement()
    sourceCanvasRef.current = sourceCanvas
    sourceCanvas.style.width = '100%'
    sourceCanvas.style.height = '100%'
    sourceCanvas.style.objectFit = 'contain'
    sourceCanvas.style.display = 'block'
    host.appendChild(sourceCanvas)
    const publishCanvas = document.createElement('canvas')
    const publishCtx = publishCanvas.getContext('2d', { alpha: false })
    let captureBusy = false
    let nextCaptureAt = 0
    let appliedWidth = 0
    let appliedHeight = 0

    const applyOutputSize = () => {
      const next = outputBufferSize(aspectRatioRef.current)
      if (next.width === appliedWidth && next.height === appliedHeight) return
      appliedWidth = next.width
      appliedHeight = next.height
      vm.resize(next.width, next.height, false)
      sourceCanvas.style.width = '100%'
      sourceCanvas.style.height = '100%'
    }
    applyOutputSizeRef.current = applyOutputSize

    const publishFrame = () => {
      if (!publishPreviewRef.current || !previewDemandRef.current || captureBusy) return
      const now = performance.now()
      if (now < nextCaptureAt) return
      nextCaptureAt = now + 33
      const mapping = mappingDraftRef.current
      let target: HTMLCanvasElement = sourceCanvas
      if (mapping.enabled && publishCtx !== null) {
        if (
          publishCanvas.width !== sourceCanvas.width ||
          publishCanvas.height !== sourceCanvas.height
        ) {
          publishCanvas.width = sourceCanvas.width
          publishCanvas.height = sourceCanvas.height
        }
        drawMappedPreview(
          publishCtx,
          sourceCanvas,
          mapping.outputs,
          publishCanvas.width,
          publishCanvas.height
        )
        target = publishCanvas
      }
      captureBusy = true
      target.toBlob(
        (blob) => {
          if (blob === null) {
            captureBusy = false
            return
          }
          blob
            .arrayBuffer()
            .then((buffer) => {
              sendVisualizerPreviewFrame(new Uint8Array(buffer))
            })
            .catch(() => undefined)
            .finally(() => {
              captureBusy = false
            })
        },
        'image/jpeg',
        0.82
      )
    }

    const resize = () => applyOutputSize()
    const schedule = () => {
      if (disposed || frameHandle !== null) return
      // requestAnimationFrame pauses when the window is hidden or minimized,
      // and Chromium can leave visibilityState as visible in that state.
      // A timer keeps frames going regardless of focus.
      frameHandle = window.setTimeout(() => {
        animate()
      }, 16) as unknown as number
    }
    const cancel = () => {
      if (frameHandle === null) return
      cancelAnimationFrame(frameHandle)
      window.clearTimeout(frameHandle)
      frameHandle = null
    }
    let lastTraceAt = 0
    let traceWasLive = false
    const copyVisualizerFrame = (source: HTMLCanvasElement) => {
      if (source.width < 2 || source.height < 2) return
      let snap = frameSnapshotRef.current
      if (snap === null) {
        snap = document.createElement('canvas')
        frameSnapshotRef.current = snap
      }
      if (snap.width !== source.width || snap.height !== source.height) {
        snap.width = source.width
        snap.height = source.height
      }
      const ctx = snap.getContext('2d')
      if (!ctx) return
      ctx.drawImage(source, 0, 0)
    }
    const publishHeliosTrace = (source: HTMLCanvasElement) => {
      const cfg = traceConfigRef.current
      if (!cfg.armed || !cfg.enabled) {
        if (traceWasLive) {
          traceWasLive = false
          void heliosSetPoints([])
        }
        return
      }
      const tracedAt = performance.now()
      if (tracedAt - lastTraceAt < 70) return
      lastTraceAt = tracedAt
      const placed = placeTracePoints(
        traceVisualizerFrame(source, cfg.effect),
        traceWarpRef.current
      )
      if (placed.length === 0) {
        if (traceWasLive) {
          traceWasLive = false
          void heliosSetPoints([])
        }
        return
      }
      traceWasLive = true
      void heliosSetPoints(placed)
    }

    const animate = () => {
      frameHandle = null
      if (disposed) return
      const now = performance.now()
      if (lastUpdateTime === null) lastUpdateTime = now
      const elapsed = now - lastUpdateTime
      if (elapsed < maxFrameMs) {
        schedule()
        return
      }
      dt.current = elapsed
      if (now - lastFpsCommitRef.current >= 200) {
        setFpsDt(Math.max(0.0001, elapsed))
        lastFpsCommitRef.current = now
      }
      lastUpdateTime = now
      framePayloadRef.current.rt = realtimeStateRef.current
      framePayloadRef.current.state = cleanStateRef.current
      const updateStartMs = performance.now()
      vm.update(dt.current, framePayloadRef.current)
      publishFrame()
      const updateDurationMs = Math.max(0, performance.now() - updateStartMs)
      // Copy and trace before this turn yields. A later animation frame sees
      // a cleared WebGL drawing buffer, so the projection and the laser go blank.
      if (mappingDraftRef.current.enabled) {
        copyVisualizerFrame(sourceCanvas)
      }
      publishHeliosTrace(sourceCanvas)

      const perf = perfSampleRef.current
      const fps = elapsed > 0 ? 1000 / elapsed : 0
      perf.fpsEma += (fps - perf.fpsEma) * 0.08
      perf.updateMsEma += (updateDurationMs - perf.updateMsEma) * 0.1
      if (now - perf.lastPerfSampleMs >= PERF_SAMPLE_MS) {
        perf.lastPerfSampleMs = now
        const stats = vm.getRuntimeStats()
        const memory = (performance as Performance & {
          memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number }
        }).memory
        const heapUsedMb = Number(memory?.usedJSHeapSize ?? 0) / (1024 * 1024)
        const heapTotalMb = Number(memory?.totalJSHeapSize ?? 0) / (1024 * 1024)

        sendTelemetryMark({
          source: 'visualizer-renderer',
          subsystem: 'visualizer.performance',
          metric: 'raf_fps',
          type: 'gauge',
          value: perf.fpsEma,
          unit: 'fps',
        })
        sendTelemetryMark({
          source: 'visualizer-renderer',
          subsystem: 'visualizer.performance',
          metric: 'update_dt_ms',
          type: 'gauge',
          value: perf.updateMsEma,
          unit: 'ms',
        })
        sendTelemetryMark({
          source: 'visualizer-renderer',
          subsystem: 'visualizer.performance',
          metric: 'renderer_memory_geometries',
          type: 'gauge',
          value: stats.memoryGeometries,
        })
        sendTelemetryMark({
          source: 'visualizer-renderer',
          subsystem: 'visualizer.performance',
          metric: 'renderer_memory_textures',
          type: 'gauge',
          value: stats.memoryTextures,
        })
        sendTelemetryMark({
          source: 'visualizer-renderer',
          subsystem: 'visualizer.performance',
          metric: 'renderer_render_calls',
          type: 'gauge',
          value: stats.renderCalls,
        })
        if (stats.shaderPrograms !== null) {
          sendTelemetryMark({
            source: 'visualizer-renderer',
            subsystem: 'visualizer.performance',
            metric: 'renderer_shader_programs',
            type: 'gauge',
            value: stats.shaderPrograms,
          })
        }
        if (heapUsedMb > 0) {
          sendTelemetryMark({
            source: 'visualizer-renderer',
            subsystem: 'visualizer.performance',
            metric: 'js_heap_used_mb',
            type: 'gauge',
            value: heapUsedMb,
            unit: 'MB',
          })
          sendTelemetryMark({
            source: 'visualizer-renderer',
            subsystem: 'visualizer.performance',
            metric: 'js_heap_total_mb',
            type: 'gauge',
            value: heapTotalMb,
            unit: 'MB',
          })
        }

        const nowMs = Date.now()
        const heapDelta = heapUsedMb > 0 ? heapUsedMb - perf.heapMbLast : 0
        const geometryDelta = stats.memoryGeometries - perf.geometryLast
        const textureDelta = stats.memoryTextures - perf.textureLast
        if (
          nowMs >= perf.growthWarnCooldownUntilMs &&
          (heapDelta >= 128 || geometryDelta >= 24 || textureDelta >= 16)
        ) {
          perf.growthWarnCooldownUntilMs = nowMs + 45000
          sendDiagnosticsEvent({
            source: 'visualizer-renderer',
            area: 'visualizer',
            event: 'renderer-growth-spike',
            level: 'warn',
            message: 'Visualizer resource growth spike detected',
            data: {
              heapDeltaMb: heapDelta,
              geometryDelta,
              textureDelta,
              heapUsedMb,
              memoryGeometries: stats.memoryGeometries,
              memoryTextures: stats.memoryTextures,
            },
          })
        }
        perf.heapMbLast = heapUsedMb > 0 ? heapUsedMb : perf.heapMbLast
        perf.geometryLast = stats.memoryGeometries
        perf.textureLast = stats.memoryTextures

        if (nowMs - perf.lastLiveSampleMs >= LIVE_SAMPLE_MS) {
          perf.lastLiveSampleMs = nowMs
          sendDiagnosticsEvent({
            source: 'visualizer-renderer',
            area: 'visualizer',
            event: 'live-sample',
            level: 'info',
            message: 'Visualizer live sample',
            data: {
              fpsEma: perf.fpsEma,
              updateMsEma: perf.updateMsEma,
              heapUsedMb,
              heapTotalMb,
              memoryGeometries: stats.memoryGeometries,
              memoryTextures: stats.memoryTextures,
              renderCalls: stats.renderCalls,
              renderTriangles: stats.renderTriangles,
              renderPoints: stats.renderPoints,
              renderLines: stats.renderLines,
              shaderPrograms: stats.shaderPrograms,
              transitionActive: stats.transitionActive,
            },
          })
        }
      }
      schedule()
    }

    const onVisibility = () => {
      cancel()
      lastUpdateTime = null
      lastFpsCommitRef.current = 0
      schedule()
    }

    const observer = new ResizeObserver(resize)
    observer.observe(host)
    document.addEventListener('visibilitychange', onVisibility)
    sendTelemetryMark({
      source: 'visualizer-renderer',
      subsystem: 'visualizer',
      metric: 'started',
      type: 'counter',
      by: 1,
    })
    resize()
    onVisibility()

    return () => {
      disposed = true
      cancel()
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      applyOutputSizeRef.current = null
      vm.dispose()
      mappingGpuRef.current?.dispose()
      mappingGpuRef.current = null
      if (sourceCanvasRef.current === sourceCanvas) sourceCanvasRef.current = null
      if (traceWasLive) {
        traceWasLive = false
        void heliosSetPoints([])
      }
      sendTelemetryMark({
        source: 'visualizer-renderer',
        subsystem: 'visualizer',
        metric: 'stopped',
        type: 'counter',
        by: 1,
      })
    }
  }, [])

  useEffect(() => {
    applyOutputSizeRef.current?.()
  }, [visualSceneConfig.previewAspectRatio])

  useEffect(() => {
    if (!publishPreview) {
      previewDemandRef.current = false
      return
    }
    sendVisualizerPreviewHello()
    return onVisualizerPreviewDemand((wanted) => {
      previewDemandRef.current = wanted
    })
  }, [publishPreview])

  useEffect(() => {
    if (!mappingDraft.enabled) {
      setGpuMappingActive(false)
      mappingGpuRef.current?.dispose()
      mappingGpuRef.current = null
      return
    }
    let disposed = false
    let frameHandle: number | null = null
    const gpuCanvas = mappingGpuCanvasRef.current
    if (gpuCanvas !== null && mappingGpuRef.current === null) {
      mappingGpuRef.current = new ProjectionMappingGpuCompositor(gpuCanvas)
    }
    const gpu = mappingGpuRef.current
    const useGpu = gpu !== null && gpu.ok
    setGpuMappingActive(useGpu)

    const scheduleDraw = () => {
      if (disposed || frameHandle !== null) return
      frameHandle = window.setTimeout(() => {
        draw()
      }, 16) as unknown as number
    }
    const draw = () => {
      frameHandle = null
      if (disposed) return
      const source = frameSnapshotRef.current ?? sourceCanvasRef.current
      if (source !== null && source.width > 0 && source.height > 0) {
        if (useGpu && gpu !== null) {
          gpu.resize(viewportSize.width, viewportSize.height)
          const ok = gpu.draw(source, mappingDraft.outputs)
          if (!ok) {
            setGpuMappingActive(false)
          }
        } else {
          // Canvas2D fallback when WebGL compositor is unavailable.
          for (const output of mappingDraft.outputs) {
            if (!output.enabled) continue
            const canvas = outputCanvasRefs.current[output.id]
            if (!canvas) continue
            if (
              canvas.width !== viewportSize.width ||
              canvas.height !== viewportSize.height
            ) {
              canvas.width = viewportSize.width
              canvas.height = viewportSize.height
            }
            const ctx = canvas.getContext('2d')
            if (!ctx) continue
            const sr = output.sourceRect
            const sx = Math.round(sr.x * source.width)
            const sy = Math.round(sr.y * source.height)
            const sw = Math.max(1, Math.round(sr.width * source.width))
            const sh = Math.max(1, Math.round(sr.height * source.height))
            ctx.clearRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
          }
        }
      }
      scheduleDraw()
    }
    const onMappingVisibility = () => {
      if (frameHandle !== null) {
        cancelAnimationFrame(frameHandle)
        window.clearTimeout(frameHandle)
        frameHandle = null
      }
      scheduleDraw()
    }
    document.addEventListener('visibilitychange', onMappingVisibility)
    scheduleDraw()
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onMappingVisibility)
      if (frameHandle !== null) {
        cancelAnimationFrame(frameHandle)
        window.clearTimeout(frameHandle)
      }
    }
  }, [mappingDraft.enabled, mappingDraft.outputs, viewportSize.height, viewportSize.width])

  const keystoneH = useMemo(() => {
    if (!activeOutput) return []
    const warp = homographyFromCorners(activeOutput.corners)
    const lines: string[] = []
    for (let i = 0; i <= KEYSTONE_DIV; i++) {
      const v = i / KEYSTONE_DIV
      const points: string[] = []
      for (let j = 0; j <= KEYSTONE_DIV; j++) {
        const u = j / KEYSTONE_DIV
        const p = projectNormalizedPoint(warp, activeOutput.corners, u, v)
        points.push(`${p.x * 100},${p.y * 100}`)
      }
      lines.push(points.join(' '))
    }
    return lines
  }, [activeOutput])

  const keystoneV = useMemo(() => {
    if (!activeOutput) return []
    const warp = homographyFromCorners(activeOutput.corners)
    const lines: string[] = []
    for (let i = 0; i <= KEYSTONE_DIV; i++) {
      const u = i / KEYSTONE_DIV
      const points: string[] = []
      for (let j = 0; j <= KEYSTONE_DIV; j++) {
        const v = j / KEYSTONE_DIV
        const p = projectNormalizedPoint(warp, activeOutput.corners, u, v)
        points.push(`${p.x * 100},${p.y * 100}`)
      }
      lines.push(points.join(' '))
    }
    return lines
  }, [activeOutput])

  return (
    <Root ref={visualizerDiv}>
      {!viewportOnly && mappingDraft.enabled ? (
        <MappingRibbon ref={mappingRibbonRef} data-mapping-ribbon="true" role="toolbar" aria-label="Projection mapping tools">
          <MappingRibbonGroup data-mapping-group="view">
            <MappingRibbonTools>
              <MappingRibbonTool active={mappingDraft.showAlignmentGrid} title="Show or hide the alignment grid" label="Align Grid" onClick={() => patchProjectionMapping((cur) => ({ showAlignmentGrid: !cur.showAlignmentGrid }))}>
                <path d="M2.5 2.5h11v11h-11z" />
                <path d="M6.2 2.5v11M9.8 2.5v11M2.5 6.2h11M2.5 9.8h11" />
              </MappingRibbonTool>
              <MappingRibbonTool active={mappingDraft.showKeystoneGrid} title="Show or hide the keystone grid" label="Keystone" onClick={() => patchProjectionMapping((cur) => ({ showKeystoneGrid: !cur.showKeystoneGrid }))}>
                <path d="M3.2 3.2h9.6l-1.4 9.6H4.6z" />
                <path d="M4.4 6.4h7.2M4.8 9.4h6.4M6.2 3.2l-.5 9.6M9.8 3.2l.5 9.6" />
              </MappingRibbonTool>
              <MappingRibbonTool
                active={mappingDraft.showSelectedOutputGrid}
                title="Show grid overlay on selected output in projection"
                label="Output Grid"
                onClick={() =>
                  patchProjectionMapping((cur) => ({
                    showSelectedOutputGrid: !cur.showSelectedOutputGrid,
                  }))
                }
              >
                <path d="M2.5 2.5h11v11h-11z" />
                <path d="M2.5 8h11M8 2.5v11" />
              </MappingRibbonTool>
              <MappingRibbonTool active={snapToGrid} title="Snap moved corners and surfaces to the alignment grid" label={snapToGrid ? 'Snap On' : 'Snap Off'} onClick={() => setSnapToGrid((current) => !current)}>
                <path d="M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z" />
              </MappingRibbonTool>
              <MappingRibbonTool active={showMappingHandles} title="Show or hide corner and edge handles" label={showMappingHandles ? 'Handles On' : 'Handles Off'} onClick={() => setShowMappingHandles((current) => !current)}>
                <path d="M3 3h10v10H3z" />
                <path d="M2 2h2.2v2.2H2zM11.8 2H14v2.2h-2.2zM2 11.8h2.2V14H2zM11.8 11.8H14V14h-2.2z" />
              </MappingRibbonTool>
              <MappingRibbonTool active={boxSelectEnabled} title="Enable marquee selection mode" label={boxSelectEnabled ? 'Box Select On' : 'Box Select Off'} onClick={() => setBoxSelectEnabled((current) => !current)}>
                <path d="M3 3h3M10 3h3M3 13h3M10 13h3M3 3v3M13 3v3M3 10v3M13 10v3" />
              </MappingRibbonTool>
            </MappingRibbonTools>
            <MappingRibbonLabel data-mapping-caption="true">View</MappingRibbonLabel>
          </MappingRibbonGroup>
          <MappingRibbonDivider aria-hidden="true" data-mapping-divider="true" />
          <MappingRibbonGroup data-mapping-group="surface">
            <MappingRibbonTools>
              <OutputSelect
                value={activeOutput?.id ?? ''}
                onChange={(event) => {
                  const nextId = event.target.value
                  setSelectedOutputIds([nextId])
                  setSelectedGrabPoint(null)
                  patchProjectionMapping({ activeOutputId: nextId })
                }}
                title="Select the active mapping output"
              >
                {mappingDraft.outputs.map((o, i) => <option key={o.id} value={o.id}>{o.name || `Output ${i + 1}`}</option>)}
              </OutputSelect>
              <MappingRibbonTool
                title="Add a mapping output"
                label="Add"
                onClick={() => {
                  patchProjectionMapping((cur) => {
                    const nextIndex = cur.outputs.length + 1
                    const output: ProjectionMappingOutput = {
                      id: makeOutputId(),
                      name: `Output ${nextIndex}`,
                      enabled: true,
                      sourceRect: { x: 0, y: 0, width: 1, height: 1 },
                      corners: [
                        { x: 0, y: 0 },
                        { x: 1, y: 0 },
                        { x: 1, y: 1 },
                        { x: 0, y: 1 },
                      ],
                    }
                    return {
                      activeOutputId: output.id,
                      outputs: [...cur.outputs, output],
                    }
                  })
                }}
              >
                <path d="M8 3.2v9.6M3.2 8h9.6" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Duplicate the active output"
                label="Duplicate"
                onClick={() => {
                  if (!activeOutput) return
                  const copy = { ...activeOutput, id: makeOutputId(), name: `${activeOutput.name} Copy`, corners: activeOutput.corners.map((c) => ({ x: clampCornerCoord(c.x + 0.04), y: clampCornerCoord(c.y + 0.04) })) as ProjectionMappingOutput['corners'] }
                  patchProjectionMapping((cur) => ({ activeOutputId: copy.id, outputs: [...cur.outputs, copy] }))
                }}
              >
                <path d="M5.2 5.2h7.2v7.2H5.2z" />
                <path d="M3.6 10.4V3.6h6.8" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Split the active output into a 2 by 2 grid"
                label="Split 2x2"
                onClick={() => {
                  if (!activeOutput) return
                  const split = split2x2(activeOutput)
                  patchProjectionMapping((cur) => {
                    const index = cur.outputs.findIndex((o) => o.id === activeOutput.id)
                    if (index < 0) return {}
                    const outputs = [...cur.outputs]
                    outputs.splice(index, 1, ...split)
                    return { activeOutputId: split[0].id, outputs }
                  })
                }}
              >
                <path d="M2.6 2.6h10.8v10.8H2.6z" />
                <path d="M8 2.6v10.8M2.6 8h10.8" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Delete the selected outputs"
                label="Delete"
                onClick={() => {
                  const selection =
                    selectedOutputIds.length > 0
                      ? selectedOutputIds
                      : activeOutput
                      ? [activeOutput.id]
                      : []
                  if (selection.length <= 0) return
                  const canDelete = mappingDraft.outputs.length > selection.length
                  if (!canDelete) {
                    postMappingMessage('At least one output is required')
                    return
                  }
                  patchProjectionMapping((cur) => {
                    const outputs = cur.outputs.filter((o) => !selection.includes(o.id))
                    return { activeOutputId: outputs[0]?.id ?? null, outputs }
                  })
                  setSelectedOutputIds([])
                  setSelectedGrabPoint(null)
                  postMappingMessage(
                    selection.length === 1
                      ? 'Output deleted'
                      : `${selection.length} outputs deleted`
                  )
                }}
              >
                <path d="M4 4.6h8M6.2 4.6V3.4h3.6v1.2M5.2 4.6l.6 8h4.4l.6-8" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Copy the current mapping"
                label="Copy"
                onClick={() => {
                  mappingClipboardRef.current = cloneProjectionMapping(mappingDraftRef.current)
                  postMappingMessage('Mapping copied')
                }}
              >
                <path d="M5.4 5.4h6.8v7.2H5.4z" />
                <path d="M3.8 10.2V3.4h6.6" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Paste the copied mapping"
                label="Paste"
                onClick={() => {
                  if (!mappingClipboardRef.current) { postMappingMessage('No copied mapping yet'); return }
                  patchProjectionMapping(cloneProjectionMapping(mappingClipboardRef.current))
                  postMappingMessage('Mapping pasted')
                }}
              >
                <path d="M4.4 4.2h7.2v9H4.4z" />
                <path d="M6.2 4.2V2.8h3.6v1.4" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Keep this mapping for the whole visualizer"
                label="Copy To All"
                onClick={() => {
                  dispatch(setVisualProjectionMapping(sanitizeProjectionMapping(mappingDraftRef.current)))
                  postMappingMessage('Mapping applies to every visual scene')
                }}
              >
                <path d="M3.2 3.2h6.2v6.2H3.2z" />
                <path d="M6.6 6.6h6.2v6.2H6.6z" />
              </MappingRibbonTool>
            </MappingRibbonTools>
            <MappingRibbonLabel data-mapping-caption="true">Surface</MappingRibbonLabel>
          </MappingRibbonGroup>
          <MappingRibbonDivider aria-hidden="true" data-mapping-divider="true" />
          <MappingRibbonGroup data-mapping-group="transform">
            <MappingRibbonTools>
              <MappingRibbonTool
                title="Mirror the selected surface horizontally"
                label="Mirror H"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: mirrorOutputCorners(output.corners, 'horizontal') }),
                    'Mirrored horizontally'
                  )
                }
              >
                <path d="M8 2.4v11.2" />
                <path d="M6.4 4.2 3.2 8l3.2 3.8zM9.6 4.2 12.8 8 9.6 11.8z" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Mirror the selected surface vertically"
                label="Mirror V"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: mirrorOutputCorners(output.corners, 'vertical') }),
                    'Mirrored vertically'
                  )
                }
              >
                <path d="M2.4 8h11.2" />
                <path d="M4.2 6.4 8 3.2l3.8 3.2zM4.2 9.6 8 12.8l3.8-3.2z" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Flip the mapped image horizontally"
                label="Flip H"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: flipOutputCorners(output.corners, 'horizontal') }),
                    'Flipped horizontally'
                  )
                }
              >
                <path d="M3 4.2h4.2v7.6H3zM8.8 4.2H13v7.6H8.8z" />
                <path d="M7.4 8h1.2" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Flip the mapped image vertically"
                label="Flip V"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: flipOutputCorners(output.corners, 'vertical') }),
                    'Flipped vertically'
                  )
                }
              >
                <path d="M4.2 3h7.6v4.2H4.2zM4.2 8.8h7.6V13H4.2z" />
                <path d="M8 7.4v1.2" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Rotate the selected surface 90 degrees counterclockwise"
                label="Rotate Left"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({
                      ...output,
                      corners: rotateOutputCorners(output.corners, -90, viewportSize.width, viewportSize.height),
                    }),
                    'Rotated left'
                  )
                }
              >
                <path d="M4.2 7.2A4.2 4.2 0 1 1 8 12.2" />
                <path d="M4.2 4.4v2.8H7" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Rotate the selected surface 90 degrees clockwise"
                label="Rotate Right"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({
                      ...output,
                      corners: rotateOutputCorners(output.corners, 90, viewportSize.width, viewportSize.height),
                    }),
                    'Rotated right'
                  )
                }
              >
                <path d="M11.8 7.2A4.2 4.2 0 1 0 8 12.2" />
                <path d="M11.8 4.4v2.8H9" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Rotate the selected surface 180 degrees"
                label="Rotate 180"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({
                      ...output,
                      corners: rotateOutputCorners(output.corners, 180, viewportSize.width, viewportSize.height),
                    }),
                    'Rotated 180'
                  )
                }
              >
                <path d="M4 8a4 4 0 1 0 4-4" />
                <path d="M8 2.4 6.2 4 8 5.6" />
                <path d="M12 8a4 4 0 1 0-4 4" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Rotate the selected surface 5 degrees counterclockwise"
                label="Rotate -5°"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({
                      ...output,
                      corners: rotateOutputCorners(output.corners, -5, viewportSize.width, viewportSize.height),
                    }),
                    'Rotated -5°'
                  )
                }
              >
                <path d="M5 11.2 8 3.6l3 7.6" />
                <path d="M6.2 8.6h3.6" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Rotate the selected surface 5 degrees clockwise"
                label="Rotate 5°"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({
                      ...output,
                      corners: rotateOutputCorners(output.corners, 5, viewportSize.width, viewportSize.height),
                    }),
                    'Rotated 5°'
                  )
                }
              >
                <path d="M5 4.8 8 12.4l3-7.6" />
                <path d="M6.2 9.2h3.6" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Scale the selected surface down"
                label="Scale Down"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: scaleOutputCorners(output.corners, 0.9) }),
                    'Scaled down'
                  )
                }
              >
                <path d="M3.2 3.2h9.6v9.6H3.2z" />
                <path d="M5.6 8h4.8" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Scale the selected surface up"
                label="Scale Up"
                onClick={() =>
                  transformSelectedOutputs(
                    (output) => ({ ...output, corners: scaleOutputCorners(output.corners, 1.1) }),
                    'Scaled up'
                  )
                }
              >
                <path d="M3.2 3.2h9.6v9.6H3.2z" />
                <path d="M5.6 8h4.8M8 5.6v4.8" />
              </MappingRibbonTool>
              <MappingRibbonTool
                title="Reset the selected surface transform"
                label="Reset Transform"
                onClick={() => transformSelectedOutputs((output) => resetOutputTransform(output), 'Transform reset')}
              >
                <path d="M4.2 6.2A4 4 0 1 1 4.6 10" />
                <path d="M4.2 3.6v2.8H7" />
              </MappingRibbonTool>
            </MappingRibbonTools>
            <MappingRibbonLabel data-mapping-caption="true">Transform</MappingRibbonLabel>
          </MappingRibbonGroup>
        </MappingRibbon>
      ) : null}
      <CanvasViewport style={{ top: mappingRibbonHeight }}>
        <ViewportFrame ref={viewportFrameRef} style={{ width: `${viewportSize.width}px`, height: `${viewportSize.height}px` }}>
          <SourceStage ref={sourceHostRef} style={{ opacity: mappingDraft.enabled ? 0 : 1 }} />
          {mappingDraft.enabled ? (
            <>
              <MappingGpuCanvas
                ref={mappingGpuCanvasRef}
                style={{ display: gpuMappingActive ? 'block' : 'none' }}
              />
              {!gpuMappingActive ? (
                <OutputHost>
                  {mappingDraft.outputs.filter((o) => o.enabled).map((output) => (
                    <OutputSurface
                      key={output.id}
                      style={{
                        transform:
                          cssMatrix3dFromCorners(
                            output.corners,
                            viewportSize.width,
                            viewportSize.height
                          ) ?? 'none',
                      }}
                    >
                      <OutputCanvas
                        ref={(node) => {
                          outputCanvasRefs.current[output.id] = node
                        }}
                      />
                      {mappingDraft.showSelectedOutputGrid &&
                      activeOutput?.id === output.id ? (
                        <OutputGridOverlay />
                      ) : null}
                    </OutputSurface>
                  ))}
                </OutputHost>
              ) : mappingDraft.showSelectedOutputGrid && activeOutput ? (
                <OutputHost>
                  <OutputGridOverlay
                    style={{
                      clipPath: `polygon(${activeOutput.corners
                        .map((c) => `${c.x * 100}% ${c.y * 100}%`)
                        .join(', ')})`,
                    }}
                  />
                </OutputHost>
              ) : null}
            </>
          ) : null}

          {mappingDraft.enabled && !viewportOnly ? (
            <ProjectionOverlay onPointerDown={onOverlayPointerDown}>
              {mappingDraft.showAlignmentGrid && Array.from({ length: GRID_DIV + 1 }).map((_, i) => {
                const t = (i / GRID_DIV) * 100
                return <GridLine key={`v-${i}`} x1={`${t}%`} y1="0%" x2={`${t}%`} y2="100%" />
              })}
              {mappingDraft.showAlignmentGrid && Array.from({ length: GRID_DIV + 1 }).map((_, i) => {
                const t = (i / GRID_DIV) * 100
                return <GridLine key={`h-${i}`} x1="0%" y1={`${t}%`} x2="100%" y2={`${t}%`} />
              })}
              {mappingDraft.outputs.map((o) => (
                <ProjectionQuad
                  key={o.id}
                  $active={activeOutput?.id === o.id}
                  $selected={selectedOutputIds.includes(o.id)}
                  points={o.corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                  onPointerDown={(event) => startOutputDrag(o, event)}
                />
              ))}
              {mappingDraft.showKeystoneGrid ? keystoneH.map((p, i) => <KeystoneLine key={`kh-${i}`} points={p} />) : null}
              {mappingDraft.showKeystoneGrid ? keystoneV.map((p, i) => <KeystoneLine key={`kv-${i}`} points={p} />) : null}
              {marqueeRect ? (
                <MarqueeRect
                  x={`${marqueeRect.minX * 100}%`}
                  y={`${marqueeRect.minY * 100}%`}
                  width={`${(marqueeRect.maxX - marqueeRect.minX) * 100}%`}
                  height={`${(marqueeRect.maxY - marqueeRect.minY) * 100}%`}
                />
              ) : null}
            </ProjectionOverlay>
          ) : null}

          {mappingDraft.enabled && !viewportOnly && activeOutput && showMappingHandles
            ? activeOutput.corners.map((corner, index) => (
                <CornerHandle
                  key={`c-${index}`}
                  type="button"
                  $selected={
                    selectedGrabPoint?.outputId === activeOutput.id &&
                    selectedGrabPoint?.cornerIndex === index
                  }
                  style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setSelectedGrabPoint({
                      outputId: activeOutput.id,
                      cornerIndex: index as CornerIndex,
                    })
                  }}
                  onPointerDown={(event) => startCornerDrag(activeOutput.id, index as CornerIndex, event)}
                  data-mapping-handle="corner"
                  data-corner-index={index}
                  title={`Corner ${index + 1}`}
                />
              ))
            : null}

          {mappingDraft.enabled && !viewportOnly && activeOutput && showMappingHandles
            ? EDGE_CORNERS.map((pair, index) => {
                const a = activeOutput.corners[pair[0]]
                const b = activeOutput.corners[pair[1]]
                return (
                  <EdgeHandle
                    key={`e-${index}`}
                    type="button"
                    style={{
                      left: `${((a.x + b.x) / 2) * 100}%`,
                      top: `${((a.y + b.y) / 2) * 100}%`,
                    }}
                    onPointerDown={(event) =>
                      startEdgeDrag(activeOutput.id, index as CornerIndex, event)
                    }
                    data-mapping-handle="edge"
                    data-edge-index={index}
                    title={`Edge ${index + 1}`}
                  />
                )
              })
            : null}
        </ViewportFrame>
      </CanvasViewport>

      {!viewportOnly ? <FPS dt={fpsDt} /> : null}

      {!viewportOnly && mappingMessage.trim().length > 0 ? <MappingToast>{mappingMessage}</MappingToast> : null}

      {!viewportOnly ? (
        <TopRightButtons>
          <IconButton title="Streaming Settings" onClick={() => setStreamingOpen(true)}>
            <CastConnectedIcon />
          </IconButton>
          <OpenVisualizerButton />
        </TopRightButtons>
      ) : null}

      {!viewportOnly ? (
        <VisualizerStreamingModal open={streamingOpen} onClose={() => setStreamingOpen(false)} />
      ) : null}

      {showLaserOutput && !viewportOnly ? (
        <HeliosOutputPanel onTraceConfig={onTraceConfig} />
      ) : null}
    </Root>
  )
}

const Root = styled.div`position: relative; flex: 1 0 0; height: 100%; overflow: hidden;`
const CanvasViewport = styled.div`position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden;`
const ViewportFrame = styled.div`position: relative;`
const SourceStage = styled.div`position: absolute; inset: 0; background: #000; transition: opacity 140ms linear;`
const MappingGpuCanvas = styled.canvas`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 2;
  background: #000;
`
const OutputHost = styled.div`position: absolute; inset: 0; pointer-events: none; z-index: 2;`
const OutputSurface = styled.div`position: absolute; inset: 0; transform-origin: 0 0; will-change: transform;`
const OutputCanvas = styled.canvas`position: absolute; inset: 0; width: 100%; height: 100%;`
const OutputGridOverlay = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(to right, rgba(255, 255, 255, 0.28) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.28) 1px, transparent 1px);
  background-size: calc(100% / ${GRID_DIV}) calc(100% / ${GRID_DIV});
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
`
const ProjectionOverlay = styled.svg`position: absolute; inset: 0; width: 100%; height: 100%; z-index: 3; pointer-events: auto;`
const GridLine = styled.line`stroke: #ffffff28; stroke-width: 0.22; pointer-events: none;`
const KeystoneLine = styled.polyline`fill: none; stroke: #67d4ff66; stroke-width: 0.26; pointer-events: none;`
const ProjectionQuad = styled.polygon<{ $active: boolean; $selected: boolean }>`
  fill: rgba(0, 0, 0, 0.001);
  stroke: ${(props) =>
    props.$active
      ? '#7fe6ff'
      : props.$selected
      ? '#9dd0ffcc'
      : '#4f8da755'};
  stroke-width: ${(props) => (props.$active ? 0.46 : props.$selected ? 0.38 : 0.3)};
  pointer-events: auto;
  cursor: pointer;
`
const MarqueeRect = styled.rect`
  fill: rgba(111, 212, 255, 0.12);
  stroke: #80dcff;
  stroke-width: 0.32;
  stroke-dasharray: 0.7 0.45;
  pointer-events: none;
`
const EdgeHandle = styled.button`
  position: absolute;
  z-index: 4;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  margin-top: -6px;
  border-radius: 2px;
  border: 1px solid #ffe7a3;
  background: #f0b429;
  box-shadow: 0 0 0 1px #000000aa;
  cursor: grab;
  padding: 0;
  &:active {
    cursor: grabbing;
  }
`
const CornerHandle = styled.button<{ $selected: boolean }>`
  position: absolute;
  z-index: 4;
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  border-radius: 999px;
  border: 1px solid ${(props) => (props.$selected ? '#ffffff' : '#d8f5ff')};
  background: ${(props) => (props.$selected ? '#13a9ff' : '#2ec8ff')};
  box-shadow: ${(props) =>
    props.$selected
      ? '0 0 0 2px #57ceff66, 0 0 0 1px #000000aa'
      : '0 0 0 1px #000000aa'};
  cursor: grab;
  padding: 0;
  &:active {
    cursor: grabbing;
  }
`
const MappingRibbon = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  z-index: 6;
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 0;
  padding: 0.16rem 0.18rem 0.1rem;
  box-sizing: border-box;
  background: #1a2230;
  border-bottom: 1px solid #0b1018;
  box-shadow: inset 0 -1px 0 #2c384c;
`
const MappingRibbonGroup = styled.div`
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 0.06rem;
  min-width: 0;
  padding: 0 0.3rem 0.04rem;
`
const MappingRibbonTools = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1px;
  min-width: 0;
  min-height: 2.64rem;
`
const MappingRibbonDivider = styled.div`
  width: 1px;
  align-self: stretch;
  margin: 0.18rem 0.1rem 0.16rem;
  background: #3a465a;
  flex: 0 0 1px;
`
const MappingRibbonLabel = styled.span`
  display: block;
  height: 0.72rem;
  color: #8ea0b8;
  font-size: 0.58rem;
  line-height: 0.72rem;
  letter-spacing: 0.06em;
  text-align: center;
  text-transform: uppercase;
`
const RibbonToolButton = styled.button<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  box-sizing: border-box;
  gap: 0.06rem;
  width: 3.58rem;
  height: 2.64rem;
  border: 1px solid ${(props) => (props.$active ? '#6aa7c8' : 'transparent')};
  border-radius: 1px;
  background: ${(props) => (props.$active ? '#24384a' : 'transparent')};
  color: #d7e2f2;
  padding: 0.14rem 0.08rem 0.08rem;
  cursor: pointer;
  &:hover {
    background: #243140;
    border-color: #4d5d74;
  }
  &:active {
    background: #1c2836;
  }
`
const RibbonToolIcon = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  color: #d5e4f6;
`
const RibbonToolLabel = styled.span`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 1.22rem;
  font-size: 0.58rem;
  line-height: 1.05;
  text-align: center;
  white-space: normal;
`
const OutputSelect = styled.select`
  align-self: center;
  box-sizing: border-box;
  width: 6.5rem;
  height: 2.64rem;
  max-width: 7.4rem;
  border: 1px solid #4a5870;
  border-radius: 1px;
  background: #121925;
  color: #dbe8ff;
  padding: 0 0.28rem;
  font-size: 0.64rem;
`
const MappingToast = styled.div`position: absolute; left: 1rem; bottom: 0.9rem; z-index: 5; border: 1px solid #ffffff3f; background: #0f1726df; color: #e5eeff; border-radius: 0.3rem; padding: 0.2rem 0.45rem; font-size: 0.7rem; pointer-events: none;`
const TopRightButtons = styled.div`position: absolute; right: 1rem; top: 1rem; display: flex; align-items: center; gap: 0.25rem; z-index: 5;`
