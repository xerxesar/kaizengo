import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from 'react'
import L from 'leaflet'
import { Maximize2, Plus, Trash2, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { attachmentBounds, parseAttachmentControlPoints } from './map-attachments'
import type {
  MapAttachment,
  MapAttachmentBounds,
  MapAttachmentShape,
  MapAttachmentUpdateInput,
  MapControlPoint,
} from './map-attachments'
import { MAP_SHAPES, normalizeShape } from './map-shapes'

const DEFAULT_COLOR = '#2563eb'
const DEFAULT_OPACITY = 0.75
const DEFAULT_BOUNDS: MapAttachmentBounds = { north: 85, south: -85, east: 180, west: -180 }
const DEFAULT_MAP_CENTER: [number, number] = [20, 0]
const DEFAULT_MAP_ZOOM = 2
const REFERENCE_MAP_MAX_ZOOM = 14
const GCP_MIN_POINTS = 3
const MIN_IMAGE_ZOOM = 0.02
const MAX_IMAGE_ZOOM = 24
const IMAGE_ZOOM_STEP = 1.35
const FIT_PADDING_RATIO = 0.94
const DRAG_THRESHOLD_PX = 3
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const ACTIVE_MARKER_COLOR = '#f59e0b'
const MARKER_COLOR = '#2563eb'

function crosshairSvg(color: string): string {
  return `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
  <g stroke="#ffffff" stroke-width="4" stroke-linecap="round">
    <line x1="12" y1="2" x2="12" y2="8"/>
    <line x1="12" y1="16" x2="12" y2="22"/>
    <line x1="2" y1="12" x2="8" y2="12"/>
    <line x1="16" y1="12" x2="22" y2="12"/>
  </g>
  <circle cx="12" cy="12" r="4" fill="none" stroke="#ffffff" stroke-width="4"/>
  <g stroke="${color}" stroke-width="2" stroke-linecap="round">
    <line x1="12" y1="2" x2="12" y2="8"/>
    <line x1="12" y1="16" x2="12" y2="22"/>
    <line x1="2" y1="12" x2="8" y2="12"/>
    <line x1="16" y1="12" x2="22" y2="12"/>
  </g>
  <circle cx="12" cy="12" r="4" fill="none" stroke="${color}" stroke-width="2"/>
  <circle cx="12" cy="12" r="1.5" fill="${color}"/>
</svg>`
}

function gcpCrosshairIcon(active: boolean): L.DivIcon {
  return L.divIcon({
    className: 'kg-gcp-crosshair',
    html: crosshairSvg(active ? ACTIVE_MARKER_COLOR : MARKER_COLOR),
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    tooltipAnchor: [0, -14],
  })
}

function NumericCell(props: {
  value: number
  digits: number
  min?: number
  max?: number
  className?: string
  ariaLabel: string
  onFocus?: () => void
  onCommit: (value: number) => void
}) {
  const formatted = props.value.toFixed(props.digits)

  function commit(raw: string) {
    if (raw.trim() === '') return
    let value = Number(raw)
    if (!Number.isFinite(value)) return
    if (props.min != null) value = Math.max(props.min, value)
    if (props.max != null) value = Math.min(props.max, value)
    props.onCommit(value)
  }

  return (
    <input
      type="number"
      step="any"
      min={props.min}
      max={props.max}
      defaultValue={formatted}
      aria-label={props.ariaLabel}
      title={props.ariaLabel}
      className={cn(
        'h-6 rounded-[var(--kg-radius-sm)] border border-[var(--kg-border)] bg-[var(--kg-field)] px-1 text-xs tabular-nums',
        props.className,
      )}
      onFocus={props.onFocus}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          event.currentTarget.value = formatted
          event.currentTarget.blur()
        }
      }}
    />
  )
}

type Props = {
  attachment: MapAttachment
  initialBounds: MapAttachmentBounds | null
  onClose: () => void
  onSave: (patch: MapAttachmentUpdateInput) => Promise<void>
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

function normalizeNumericText(raw: string): string {
  let text = raw
    .trim()
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[٬\s]/g, '')

  if (text.includes(',') && !text.includes('.')) {
    const parts = text.split(',')
    text = parts.length === 2 ? `${parts[0]}.${parts[1]}` : text.replace(/,/g, '')
  }

  return text
}

function parseNumberInput(raw: string): number | null {
  const text = normalizeNumericText(raw)
  if (text === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

function safeBounds(bounds: MapAttachmentBounds | null | undefined): MapAttachmentBounds {
  if (!bounds) return DEFAULT_BOUNDS
  const north = Number(bounds.north)
  const south = Number(bounds.south)
  const east = Number(bounds.east)
  const west = Number(bounds.west)

  if (
    !Number.isFinite(north) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(west) ||
    north <= south ||
    east <= west ||
    north > 90 ||
    south < -90 ||
    east > 180 ||
    west < -180
  ) {
    return DEFAULT_BOUNDS
  }

  return { north, south, east, west }
}

function solveLinear3(matrix: number[][], rhs: number[]): number[] | null {
  const rows = matrix.map((row, index) => [...row, rhs[index]])

  for (let col = 0; col < 3; col++) {
    let pivot = col
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot = row
    }
    if (Math.abs(rows[pivot][col]) < 1e-12) return null
    if (pivot !== col) [rows[col], rows[pivot]] = [rows[pivot], rows[col]]
    for (let row = col + 1; row < 3; row++) {
      const factor = rows[row][col] / rows[col][col]
      for (let c = col; c < 4; c++) rows[row][c] -= factor * rows[col][c]
    }
  }

  const solution = [0, 0, 0]

  for (let row = 2; row >= 0; row--) {
    let sum = rows[row][3]
    for (let col = row + 1; col < 3; col++) sum -= rows[row][col] * solution[col]
    solution[row] = sum / rows[row][row]
  }

  return solution
}

function fitCoefficients(
  points: MapControlPoint[],
  target: (point: MapControlPoint) => number,
): number[] | null {
  const ata = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const atb = [0, 0, 0]

  for (const point of points) {
    const row = [point.x, point.y, 1]
    const value = target(point)

    for (let i = 0; i < 3; i++) {
      atb[i] += row[i] * value
      for (let j = 0; j < 3; j++) ata[i][j] += row[i] * row[j]
    }
  }

  return solveLinear3(ata, atb)
}

function computeGcpBounds(
  points: MapControlPoint[],
  imageWidth: number,
  imageHeight: number,
): MapAttachmentBounds | null {
  if (points.length < GCP_MIN_POINTS || imageWidth <= 0 || imageHeight <= 0) return null

  const lonCoeffs = fitCoefficients(points, (point) => point.longitude)
  const latCoeffs = fitCoefficients(points, (point) => point.latitude)

  if (!lonCoeffs || !latCoeffs) return null

  const corners: Array<[number, number]> = [
    [0, 0],
    [imageWidth, 0],
    [imageWidth, imageHeight],
    [0, imageHeight],
  ]
  let north = -Infinity
  let south = Infinity
  let east = -Infinity
  let west = Infinity

  for (const [x, y] of corners) {
    const longitude = lonCoeffs[0] * x + lonCoeffs[1] * y + lonCoeffs[2]
    const latitude = latCoeffs[0] * x + latCoeffs[1] * y + latCoeffs[2]

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      return null
    }

    north = Math.max(north, latitude)
    south = Math.min(south, latitude)
    east = Math.max(east, longitude)
    west = Math.min(west, longitude)
  }

  if (north <= south || east <= west) return null

  return { north, south, east, west }
}

function formatCoordinate(value: number): string {
  return value.toFixed(6)
}

export function MapAttachmentEditDialog({ attachment, initialBounds, onClose, onSave }: Props) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const seedBounds = safeBounds(attachmentBounds(attachment) ?? initialBounds)
  const isImage = attachment.kind === 'image'
  const [name, setName] = useState(attachment.name)
  const [color, setColor] = useState(attachment.color?.trim() || DEFAULT_COLOR)
  const [shape, setShape] = useState<MapAttachmentShape>(normalizeShape(attachment.shape))
  const [opacity, setOpacity] = useState(
    String(attachment.opacity ?? DEFAULT_OPACITY),
  )
  const [north, setNorth] = useState(String(seedBounds.north))
  const [south, setSouth] = useState(String(seedBounds.south))
  const [east, setEast] = useState(String(seedBounds.east))
  const [west, setWest] = useState(String(seedBounds.west))
  const initialControlPoints = useMemo(
    () => parseAttachmentControlPoints(attachment.controlPoints),
    [attachment.controlPoints],
  )
  const [controlPoints, setControlPoints] = useState<MapControlPoint[]>(initialControlPoints)
  const [activeIndex, setActiveIndex] = useState(initialControlPoints.length > 0 ? 0 : -1)
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hoverPixel, setHoverPixel] = useState<{ x: number; y: number } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const viewportRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(zoom)
  const panRef = useRef(pan)
  zoomRef.current = zoom
  panRef.current = pan
  const imageDragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startPanX: number
    startPanY: number
    moved: boolean
  } | null>(null)
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const miniMapRef = useRef<L.Map | null>(null)
  const gcpLayerRef = useRef<L.LayerGroup | null>(null)
  const mapPickRef = useRef<(lat: number, lng: number, moveOnly: boolean) => void>(() => {})

  const gcpBounds = useMemo(
    () => computeGcpBounds(controlPoints, imageSize.width, imageSize.height),
    [controlPoints, imageSize],
  )

  function mapCenter(): { latitude: number; longitude: number } {
    const map = miniMapRef.current
    if (map) {
      const center = map.getCenter()
      return { latitude: center.lat, longitude: center.lng }
    }
    const bounds = gcpBounds ?? seedBounds
    return {
      latitude: (bounds.north + bounds.south) / 2,
      longitude: (bounds.east + bounds.west) / 2,
    }
  }

  function handleImagePick(x: number, y: number, moveOnly = false) {
    if (!imageSize.width || !imageSize.height) return
    if (moveOnly && (activeIndex < 0 || activeIndex >= controlPoints.length)) return
    const px = Math.min(imageSize.width, Math.max(0, x))
    const py = Math.min(imageSize.height, Math.max(0, y))

    if (activeIndex >= 0 && activeIndex < controlPoints.length) {
      setControlPoints((prev) =>
        prev.map((point, index) => (index === activeIndex ? { ...point, x: px, y: py } : point)),
      )
      return
    }

    const center = mapCenter()
    setControlPoints((prev) => [
      ...prev,
      { x: px, y: py, latitude: center.latitude, longitude: center.longitude },
    ])
    setActiveIndex(controlPoints.length)
  }

  function handleMapPick(latitude: number, longitude: number, moveOnly = false) {
    if (moveOnly && (activeIndex < 0 || activeIndex >= controlPoints.length)) return
    if (activeIndex >= 0 && activeIndex < controlPoints.length) {
      setControlPoints((prev) =>
        prev.map((point, index) =>
          index === activeIndex ? { ...point, latitude, longitude } : point,
        ),
      )
      return
    }

    if (!imageSize.width || !imageSize.height) return

    setControlPoints((prev) => [
      ...prev,
      {
        x: imageSize.width / 2,
        y: imageSize.height / 2,
        latitude,
        longitude,
      },
    ])
    setActiveIndex(controlPoints.length)
  }

  mapPickRef.current = handleMapPick

  function updateControlPoint(index: number, patch: Partial<MapControlPoint>) {
    setControlPoints((prev) =>
      prev.map((point, pointIndex) => (pointIndex === index ? { ...point, ...patch } : point)),
    )
  }

  function addControlPoint() {
    const center = mapCenter()
    const x = imageSize.width / 2
    const y = imageSize.height / 2
    setControlPoints((prev) => [
      ...prev,
      { x, y, latitude: center.latitude, longitude: center.longitude },
    ])
    setActiveIndex(controlPoints.length)
  }

  function removeControlPoint(index: number) {
    const next = controlPoints.filter((_, pointIndex) => pointIndex !== index)
    setControlPoints(next)

    if (next.length === 0) {
      setActiveIndex(-1)
      return
    }

    if (activeIndex === index) setActiveIndex(Math.min(index, next.length - 1))
    else if (activeIndex > index) setActiveIndex(activeIndex - 1)
  }

  function applyGcpBounds() {
    if (!gcpBounds) {
      setError(tr('k.map.edit.georef.insufficient', 'Add at least 3 valid control points.'))
      return
    }
    setNorth(formatCoordinate(gcpBounds.north))
    setSouth(formatCoordinate(gcpBounds.south))
    setEast(formatCoordinate(gcpBounds.east))
    setWest(formatCoordinate(gcpBounds.west))
    setError('')
  }

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    setImageSize({
      width: event.currentTarget.naturalWidth,
      height: event.currentTarget.naturalHeight,
    })
  }

  function fitImage() {
    const viewport = viewportRef.current
    if (!viewport || imageSize.width <= 0 || imageSize.height <= 0) return
    const rect = viewport.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nextZoom = Math.max(
      MIN_IMAGE_ZOOM,
      Math.min(
        MAX_IMAGE_ZOOM,
        Math.min(rect.width / imageSize.width, rect.height / imageSize.height) * FIT_PADDING_RATIO,
      ),
    )
    const nextPan = {
      x: (rect.width - imageSize.width * nextZoom) / 2,
      y: (rect.height - imageSize.height * nextZoom) / 2,
    }
    zoomRef.current = nextZoom
    panRef.current = nextPan
    setZoom(nextZoom)
    setPan(nextPan)
  }

  function zoomAt(factor: number, clientX?: number, clientY?: number) {
    const viewport = viewportRef.current
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    const anchorX = clientX == null ? rect.width / 2 : clientX - rect.left
    const anchorY = clientY == null ? rect.height / 2 : clientY - rect.top
    const currentZoom = zoomRef.current
    const currentPan = panRef.current
    const nextZoom = Math.max(
      MIN_IMAGE_ZOOM,
      Math.min(MAX_IMAGE_ZOOM, currentZoom * factor),
    )
    const ratio = nextZoom / currentZoom
    const nextPan = {
      x: anchorX - (anchorX - currentPan.x) * ratio,
      y: anchorY - (anchorY - currentPan.y) * ratio,
    }
    zoomRef.current = nextZoom
    panRef.current = nextPan
    setZoom(nextZoom)
    setPan(nextPan)
  }

  function viewportPixel(clientX: number, clientY: number): { x: number; y: number } | null {
    const viewport = viewportRef.current
    if (!viewport || imageSize.width <= 0 || imageSize.height <= 0) return null
    const rect = viewport.getBoundingClientRect()
    const x = (clientX - rect.left - panRef.current.x) / zoomRef.current
    const y = (clientY - rect.top - panRef.current.y) / zoomRef.current
    if (x < 0 || y < 0 || x > imageSize.width || y > imageSize.height) return null
    return { x, y }
  }

  function handleViewportPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as Element | null)?.closest?.('[data-gcp-marker]')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    imageDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanX: panRef.current.x,
      startPanY: panRef.current.y,
      moved: false,
    }
  }

  function handleViewportPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const pixel = viewportPixel(event.clientX, event.clientY)
    setHoverPixel(pixel ? { x: Math.round(pixel.x), y: Math.round(pixel.y) } : null)
    const drag = imageDragRef.current
    if (!drag) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (Math.abs(dx) > DRAG_THRESHOLD_PX || Math.abs(dy) > DRAG_THRESHOLD_PX) {
      drag.moved = true
    }
    if (!drag.moved) return
    const nextPan = { x: drag.startPanX + dx, y: drag.startPanY + dy }
    panRef.current = nextPan
    setPan(nextPan)
  }

  function endViewportPointer(event: ReactPointerEvent<HTMLDivElement>, cancel = false) {
    const drag = imageDragRef.current
    imageDragRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    if (cancel || !drag || drag.moved) return
    const pixel = viewportPixel(event.clientX, event.clientY)
    if (pixel) handleImagePick(pixel.x, pixel.y, event.ctrlKey || event.metaKey)
  }

  useEffect(() => {
    if (imageSize.width > 0 && imageSize.height > 0) fitImage()
    // Fit once per loaded image; user can zoom/pan afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageSize.width, imageSize.height])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = Math.exp(-event.deltaY * 0.0015)
      zoomAt(factor, event.clientX, event.clientY)
    }

    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
    // zoomAt uses refs for current zoom/pan; listener can stay mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const container = mapContainerRef.current
    if (!container) return

    const bounds = attachmentBounds(attachment) ?? initialBounds
    const center: [number, number] = bounds
      ? [(bounds.north + bounds.south) / 2, (bounds.east + bounds.west) / 2]
      : DEFAULT_MAP_CENTER
    const map = L.map(container, { center, zoom: DEFAULT_MAP_ZOOM })
    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(map)
    const layer = L.layerGroup().addTo(map)
    map.on('click', (event: L.LeafletMouseEvent) => {
      const original = event.originalEvent as MouseEvent | undefined
      const moveOnly = Boolean(original?.ctrlKey || original?.metaKey)
      mapPickRef.current(event.latlng.lat, event.latlng.lng, moveOnly)
    })
    if (bounds) {
      map.invalidateSize()
      map.fitBounds(
        L.latLngBounds([
          [bounds.south, bounds.west],
          [bounds.north, bounds.east],
        ]),
        { padding: [20, 20], maxZoom: REFERENCE_MAP_MAX_ZOOM },
      )
    }
    miniMapRef.current = map
    gcpLayerRef.current = layer
    window.requestAnimationFrame(() => map.invalidateSize())

    return () => {
      map.remove()
      miniMapRef.current = null
      gcpLayerRef.current = null
    }
    // Leaflet map is created once per dialog instance (keyed by attachment id).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const layer = gcpLayerRef.current
    if (!layer) return
    layer.clearLayers()

    controlPoints.forEach((point, index) => {
      if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return
      const active = index === activeIndex
      const marker = L.marker([point.latitude, point.longitude], {
        icon: gcpCrosshairIcon(active),
        riseOnHover: true,
      })
      marker.bindTooltip(String(index + 1), { direction: 'top' })
      layer.addLayer(marker)
    })
  }, [controlPoints, activeIndex])

  async function save() {
    const trimmed = name.trim()

    if (!trimmed) {
      setError(tr('k.map.import.name_required', 'Layer name is required.'))
      return
    }

    const patch: MapAttachmentUpdateInput = { name: trimmed }

    if (isImage) {
      const rawOpacity = parseNumberInput(opacity)
      const parsedOpacity = rawOpacity == null ? DEFAULT_OPACITY : Math.min(1, Math.max(0, rawOpacity))
      let parsedNorth = parseNumberInput(north)
      let parsedSouth = parseNumberInput(south)
      let parsedEast = parseNumberInput(east)
      let parsedWest = parseNumberInput(west)
      const manualBoundsValid =
        parsedNorth != null &&
        parsedSouth != null &&
        parsedEast != null &&
        parsedWest != null &&
        parsedNorth > parsedSouth &&
        parsedEast > parsedWest &&
        parsedNorth <= 90 &&
        parsedSouth >= -90 &&
        parsedEast <= 180 &&
        parsedWest >= -180

      if (!manualBoundsValid && gcpBounds) {
        parsedNorth = gcpBounds.north
        parsedSouth = gcpBounds.south
        parsedEast = gcpBounds.east
        parsedWest = gcpBounds.west
      }

      if (
        parsedNorth == null ||
        parsedSouth == null ||
        parsedEast == null ||
        parsedWest == null ||
        parsedNorth <= parsedSouth ||
        parsedEast <= parsedWest ||
        parsedNorth > 90 ||
        parsedSouth < -90 ||
        parsedEast > 180 ||
        parsedWest < -180
      ) {
        setError(tr('k.map.import.bounds_invalid', 'Enter valid image bounds (north > south, east > west).'))
        return
      }

      patch.opacity = parsedOpacity
      patch.north = parsedNorth
      patch.south = parsedSouth
      patch.east = parsedEast
      patch.west = parsedWest
      patch.controlPoints = controlPoints
    } else {
      patch.color = color
      patch.shape = shape
    }

    setSaving(true)
    setError('')

    try {
      await onSave(patch)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError))
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose()
      }}
      className={
        isImage ? 'h-[92vh] max-h-[94vh] w-[96vw] max-w-[96vw]' : 'max-w-2xl'
      }
    >
      <DialogContent className={isImage ? 'min-h-0 flex-1 overflow-hidden' : undefined}>
        <DialogHeader>
          <DialogTitle>{tr('k.map.edit.title', 'Edit map layer')}</DialogTitle>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="map-edit-name">{tr('k.map.edit.name', 'Layer name')}</Label>
              <Input
                id="map-edit-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus
              />
            </div>

            {!isImage ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-color">{tr('k.map.edit.color', 'Color')}</Label>
                  <input
                    id="map-edit-color"
                    type="color"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                    className="h-[var(--kg-control-height)] w-full cursor-pointer rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-field)] px-1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-shape">{tr('k.map.edit.shape', 'Shape')}</Label>
                  <Select
                    value={shape}
                    onValueChange={(value) => setShape(value as MapAttachmentShape)}
                  >
                    <SelectTrigger id="map-edit-shape" aria-label={tr('k.map.edit.shape', 'Shape')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MAP_SHAPES.map((item) => (
                        <SelectItem key={item} value={item}>
                          {humanizeLabel(item)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="map-edit-opacity">{tr('k.map.edit.opacity', 'Opacity')}</Label>
                <Input
                  id="map-edit-opacity"
                  type="text"
                  inputMode="decimal"
                  value={opacity}
                  onChange={(event) => setOpacity(event.target.value)}
                />
              </div>
            )}
          </div>

          {isImage ? (
            <>
              <div className="grid min-h-0 gap-4 lg:grid-cols-[1.35fr_1fr]">
                <div className="flex min-h-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-medium text-[var(--kg-text-muted)]">
                      {tr('k.map.edit.georef.image', 'Source image (click to set pixel)')}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 w-7 p-0"
                        aria-label={tr('k.map.edit.zoom_out', 'Zoom out')}
                        title={tr('k.map.edit.zoom_out', 'Zoom out')}
                        onClick={() => zoomAt(1 / IMAGE_ZOOM_STEP)}
                      >
                        <ZoomOut className="size-3.5" aria-hidden />
                      </Button>
                      <span className="min-w-12 text-center text-xs tabular-nums text-[var(--kg-text-muted)]">
                        {Math.round(zoom * 100)}%
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 w-7 p-0"
                        aria-label={tr('k.map.edit.zoom_in', 'Zoom in')}
                        title={tr('k.map.edit.zoom_in', 'Zoom in')}
                        onClick={() => zoomAt(IMAGE_ZOOM_STEP)}
                      >
                        <ZoomIn className="size-3.5" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 w-7 p-0"
                        aria-label={tr('k.map.edit.zoom_fit', 'Fit image')}
                        title={tr('k.map.edit.zoom_fit', 'Fit image')}
                        onClick={fitImage}
                      >
                        <Maximize2 className="size-3.5" aria-hidden />
                      </Button>
                    </div>
                  </div>
                  <div
                    ref={viewportRef}
                    className="relative h-[52vh] min-h-[340px] w-full cursor-grab touch-none overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] select-none active:cursor-grabbing"
                    onPointerDown={handleViewportPointerDown}
                    onPointerMove={handleViewportPointerMove}
                    onPointerUp={(event) => endViewportPointer(event)}
                    onPointerCancel={(event) => endViewportPointer(event, true)}
                    onPointerLeave={() => setHoverPixel(null)}
                  >
                    <div
                      className="absolute top-0 left-0 origin-top-left"
                      style={{
                        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                      }}
                    >
                      <img
                        src={attachment.data}
                        alt={attachment.name}
                        draggable={false}
                        onLoad={handleImageLoad}
                        className="block max-w-none select-none"
                        style={{
                          width: imageSize.width > 0 ? imageSize.width : undefined,
                          height: imageSize.height > 0 ? imageSize.height : undefined,
                        }}
                      />
                      {imageSize.width > 0
                        ? controlPoints.map((point, index) => {
                            const active = index === activeIndex
                            const color = active ? ACTIVE_MARKER_COLOR : MARKER_COLOR

                            return (
                              <button
                                key={index}
                                type="button"
                                data-gcp-marker
                                className="absolute flex size-6 items-center justify-center border-0 bg-transparent p-0"
                                style={{
                                  left: point.x,
                                  top: point.y,
                                  transform: `translate(-50%, -50%) scale(${1 / zoom})`,
                                }}
                                title={`${tr('k.map.edit.georef.point', 'Control point')} ${index + 1}`}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setActiveIndex(index)
                                }}
                              >
                                <span
                                  className="pointer-events-none block size-6 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                                  dangerouslySetInnerHTML={{ __html: crosshairSvg(color) }}
                                />
                                <span
                                  className="pointer-events-none absolute -top-1 -right-1 flex size-3.5 items-center justify-center rounded-full border border-white text-[9px] font-semibold leading-none text-white shadow"
                                  style={{ backgroundColor: color }}
                                >
                                  {index + 1}
                                </span>
                              </button>
                            )
                          })
                        : null}
                    </div>
                    {hoverPixel ? (
                      <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        x {hoverPixel.x}, y {hoverPixel.y}
                      </div>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-[var(--kg-text-muted)]">
                    {tr(
                      'k.map.edit.georef.zoom_hint',
                      'Wheel to zoom · drag to pan · click to place the active point',
                    )}
                  </p>
                </div>

                <div className="flex min-h-0 flex-col gap-1.5">
                  <div className="text-xs font-medium text-[var(--kg-text-muted)]">
                    {tr('k.map.edit.georef.map', 'Reference map (click to set coordinates)')}
                  </div>
                  <div
                    ref={mapContainerRef}
                    className="h-[52vh] min-h-[340px] w-full overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)]"
                  />
                </div>
              </div>

              <div className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-medium">
                    {tr('k.map.edit.georef.title', 'Georeferencer')}
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={addControlPoint}>
                      <Plus className="size-3.5" aria-hidden />
                      {tr('k.map.edit.georef.add', 'Add control point')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={!gcpBounds}
                      onClick={applyGcpBounds}
                    >
                      {tr('k.map.edit.georef.apply', 'Apply calculated bounds')}
                    </Button>
                  </div>
                </div>
                <p className="mb-2 text-xs text-[var(--kg-text-muted)]">
                  {tr(
                    'k.map.edit.georef.hint',
                    'Select a control point, click the source image for its pixel and the reference map for its coordinates. Three or more points calculate affine bounds.',
                  )}
                </p>
                {gcpBounds ? (
                  <p className="mb-2 text-xs text-[var(--kg-text-muted)]">
                    {tr('k.map.edit.georef.computed', 'Calculated bounds')}:{' '}
                    {formatCoordinate(gcpBounds.north)}, {formatCoordinate(gcpBounds.south)},{' '}
                    {formatCoordinate(gcpBounds.east)}, {formatCoordinate(gcpBounds.west)}
                  </p>
                ) : null}
                <div className="overflow-auto rounded-[var(--kg-radius-sm)] border border-[var(--kg-border)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]">
                      <tr>
                        <th className="px-2 py-1.5">#</th>
                        <th className="px-2 py-1.5">
                          {tr('k.map.edit.georef.pixel', 'Image pixel')}
                        </th>
                        <th className="px-2 py-1.5">
                          {tr('k.map.edit.georef.lat', 'Latitude')}
                        </th>
                        <th className="px-2 py-1.5">
                          {tr('k.map.edit.georef.lng', 'Longitude')}
                        </th>
                        <th className="px-2 py-1.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {controlPoints.map((point, index) => (
                        <tr
                          key={index}
                          className={cn(
                            'cursor-pointer border-t border-[var(--kg-border)]',
                            index === activeIndex && 'bg-[var(--kg-surface-hover)]',
                          )}
                          onClick={() => setActiveIndex(index)}
                        >
                          <td className="px-2 py-1 font-semibold">{index + 1}</td>
                          <td className="px-1 py-1">
                            <div className="flex items-center gap-1">
                              <NumericCell
                                key={`x-${index}-${point.x}`}
                                value={point.x}
                                digits={2}
                                min={0}
                                max={imageSize.width || undefined}
                                className="w-16"
                                ariaLabel={`${tr('k.map.edit.georef.point', 'Control point')} ${index + 1} X`}
                                onFocus={() => setActiveIndex(index)}
                                onCommit={(value) => updateControlPoint(index, { x: value })}
                              />
                              <NumericCell
                                key={`y-${index}-${point.y}`}
                                value={point.y}
                                digits={2}
                                min={0}
                                max={imageSize.height || undefined}
                                className="w-16"
                                ariaLabel={`${tr('k.map.edit.georef.point', 'Control point')} ${index + 1} Y`}
                                onFocus={() => setActiveIndex(index)}
                                onCommit={(value) => updateControlPoint(index, { y: value })}
                              />
                            </div>
                          </td>
                          <td className="px-1 py-1">
                            <NumericCell
                              key={`lat-${index}-${point.latitude}`}
                              value={point.latitude}
                              digits={6}
                              min={-90}
                              max={90}
                              className="w-24"
                              ariaLabel={`${tr('k.map.edit.georef.lat', 'Latitude')} ${index + 1}`}
                              onFocus={() => setActiveIndex(index)}
                              onCommit={(value) => updateControlPoint(index, { latitude: value })}
                            />
                          </td>
                          <td className="px-1 py-1">
                            <NumericCell
                              key={`lng-${index}-${point.longitude}`}
                              value={point.longitude}
                              digits={6}
                              min={-180}
                              max={180}
                              className="w-24"
                              ariaLabel={`${tr('k.map.edit.georef.lng', 'Longitude')} ${index + 1}`}
                              onFocus={() => setActiveIndex(index)}
                              onCommit={(value) => updateControlPoint(index, { longitude: value })}
                            />
                          </td>
                          <td className="px-2 py-1 text-right">
                            <button
                              type="button"
                              className="inline-flex size-5 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:text-[var(--kg-danger)]"
                              aria-label={tr('k.map.edit.georef.remove', 'Remove control point')}
                              title={tr('k.map.edit.georef.remove', 'Remove control point')}
                              onClick={(event) => {
                                event.stopPropagation()
                                removeControlPoint(index)
                              }}
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {controlPoints.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-2 py-3 text-center text-[var(--kg-text-muted)]"
                          >
                            {tr('k.map.edit.georef.empty', 'No control points yet.')}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-north">{tr('k.map.import.north', 'North')}</Label>
                  <Input
                    id="map-edit-north"
                    type="text"
                    inputMode="decimal"
                    value={north}
                    onChange={(event) => setNorth(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-south">{tr('k.map.import.south', 'South')}</Label>
                  <Input
                    id="map-edit-south"
                    type="text"
                    inputMode="decimal"
                    value={south}
                    onChange={(event) => setSouth(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-east">{tr('k.map.import.east', 'East')}</Label>
                  <Input
                    id="map-edit-east"
                    type="text"
                    inputMode="decimal"
                    value={east}
                    onChange={(event) => setEast(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-edit-west">{tr('k.map.import.west', 'West')}</Label>
                  <Input
                    id="map-edit-west"
                    type="text"
                    inputMode="decimal"
                    value={west}
                    onChange={(event) => setWest(event.target.value)}
                  />
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-[var(--kg-text-muted)]">
              {tr('k.map.import.points_found', '%s points').replace(
                '%s',
                String(attachment.pointCount ?? 0),
              )}
            </p>
          )}

          {error ? <p className="text-sm text-[var(--kg-danger)]">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            {tr('k.map.edit.cancel', 'Cancel')}
          </Button>
          <Button type="button" disabled={saving} onClick={() => void save()}>
            {tr('k.map.edit.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
