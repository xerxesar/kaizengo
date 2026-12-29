import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { LocateFixed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { showToast } from '@/components/ui/toast'
import { requestConfirm } from '@/lib/confirm'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { MapAttachmentEditDialog } from './MapAttachmentEditDialog'
import { MapImportDialog, type MapImportPayload } from './MapImportDialog'
import { MapLegend } from './MapLegend'
import { normalizeHexColor, shadeColor } from './map-colors'
import { markerIcon, normalizeShape, type KMapShape } from './map-shapes'
import {
  attachmentBounds,
  createMapAttachment,
  deleteMapAttachment,
  listMapAttachments,
  parseAttachmentPoints,
  parseMapFile,
  updateMapAttachment,
  type MapAttachment,
  type MapAttachmentBounds,
  type ParsedMapFile,
} from './map-attachments'
import {
  MAP_LEGEND_STATE_EVENT,
  clearMapUrlView,
  readMapUrlColorOverrides,
  readMapUrlLayerOverrides,
  readMapUrlOrder,
  readMapUrlPointScale,
  readMapUrlShapeOverrides,
  readMapUrlView,
  writeMapUrlColorOverrides,
  writeMapUrlLayerOverrides,
  writeMapUrlOrder,
  writeMapUrlPointScale,
  writeMapUrlShapeOverrides,
  writeMapUrlView,
} from './map-url'

const DEFAULT_CENTER: [number, number] = [20, 0]
const DEFAULT_ZOOM = 2
const DEFAULT_HEIGHT = '28rem'
const MAX_ZOOM = 19
const AUTO_FIT_MAX_ZOOM = 14
const AUTO_FIT_PADDING_RATIO = 0.2
const DEFAULT_MARKER_COLOR = '#2563eb'
const DEFAULT_IMAGE_OPACITY = 0.75
const MAX_IMAGE_LATITUDE = 85.0511
const ATTACHMENT_LAYER_PREFIX = 'attachment:'
const DEFAULT_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const DEFAULT_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
export const MAP_LAYER_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2']
const MAP_VIEW_STORAGE_PREFIX = 'kaizengo:map-view:'

type SavedMapView = {
  center: [number, number]
  zoom: number
}

function mapViewStorageKey(persistenceKey: string): string {
  return `${MAP_VIEW_STORAGE_PREFIX}${persistenceKey}`
}

function readSavedMapView(persistenceKey?: string): SavedMapView | null {
  if (!persistenceKey) return null

  try {
    const raw = localStorage.getItem(mapViewStorageKey(persistenceKey))

    if (!raw) return null

    const parsed = JSON.parse(raw) as { center?: unknown; zoom?: unknown }

    if (!Array.isArray(parsed.center) || parsed.center.length !== 2) return null

    const latitude = Number(parsed.center[0])
    const longitude = Number(parsed.center[1])
    const zoom = Number(parsed.zoom)

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(zoom) ||
      latitude < -90 ||
      latitude > 90 ||
      zoom < 0 ||
      zoom > MAX_ZOOM
    ) {
      return null
    }

    return { center: [latitude, longitude], zoom: Math.round(zoom) }
  } catch {
    return null
  }
}

function writeSavedMapView(persistenceKey: string, center: [number, number], zoom: number) {
  try {
    localStorage.setItem(mapViewStorageKey(persistenceKey), JSON.stringify({ center, zoom }))
  } catch {
    /* ignore storage quota / privacy mode */
  }
}

function clearSavedMapView(persistenceKey?: string) {
  if (!persistenceKey) return

  try {
    localStorage.removeItem(mapViewStorageKey(persistenceKey))
  } catch {
    /* ignore storage errors */
  }
}

export type KMapPoint = {
  id: string
  latitude: number
  longitude: number
  label?: string
  title?: string
  /** Plain text shown in the marker popup (newlines preserved). */
  popup?: string
  color?: string
  data?: Record<string, unknown>
}

export type { KMapShape } from './map-shapes'

export type KMapImageOverlay = {
  url: string
  /** [[south, west], [north, east]] */
  bounds: [[number, number], [number, number]]
  opacity?: number
}

export type KMapLayer = {
  id: string
  label: string
  labelKey?: string
  color?: string
  shape?: KMapShape | string
  points: KMapPoint[]
  image?: KMapImageOverlay
  /** Hierarchy metadata for grouped collection map layers. */
  parentId?: string
  depth?: number
  count?: number
  /** Default true. */
  visible?: boolean
  loading?: boolean
  error?: string
  editable?: boolean
  removable?: boolean
}

export type KMapProps = {
  layers: KMapLayer[]
  center?: [number, number]
  zoom?: number
  height?: string | number
  tileUrl?: string
  attribution?: string
  /** Fit the viewport to visible points once data loads (default true). */
  autoFit?: boolean
  /** Show the layer visibility panel (default true when layers exist). */
  showLayerPanel?: boolean
  /** Override the layer panel heading (default "Layers"). */
  layerPanelTitle?: string
  /** Persist the user's zoom/pan in localStorage under `kaizengo:map-view:<key>` (URL wins when present). */
  persistenceKey?: string
  /** Key used to store imported attachments; defaults to persistenceKey. */
  attachmentMapKey?: string
  /** Allow imported attachment layers when attachmentMapKey is available (default true). */
  attachments?: boolean
  /** Sync zoom/pan and layer visibility to URL query params (default true). */
  url?: boolean
  /** Show the reset-view control (default true). */
  showResetButton?: boolean
  className?: string
  onPointClick?: (point: KMapPoint, layer: KMapLayer) => void
  onLayerVisibilityChange?: (layerId: string, visible: boolean) => void
  onRemoveLayer?: (layer: KMapLayer) => void
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isValidCoordinate(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  )
}

function markerPopupHtml(point: KMapPoint): string {
  const parts: string[] = []
  const heading = point.title || point.label

  if (heading) {
    parts.push(`<strong>${escapeHtml(heading)}</strong>`)
  }

  if (point.popup) {
    parts.push(escapeHtml(point.popup).replace(/\n/g, '<br/>'))
  }

  return parts.join('<br/>')
}

function layerColor(layer: KMapLayer, index: number): string {
  return layer.color?.trim() || MAP_LAYER_COLORS[index % MAP_LAYER_COLORS.length] || DEFAULT_MARKER_COLOR
}

function clampZoom(zoom: number | undefined): number {
  if (!Number.isFinite(zoom)) return DEFAULT_ZOOM

  const value = Math.round(Number(zoom))
  return Math.min(MAX_ZOOM, Math.max(0, value))
}

function resolveCenter(center: [number, number] | undefined): [number, number] {
  if (!center || !isValidCoordinate(center[0], center[1])) return DEFAULT_CENTER
  return center
}

function resolveHeight(height: string | number | undefined): string | number {
  if (typeof height === 'string' && !height.trim()) return DEFAULT_HEIGHT
  return height ?? DEFAULT_HEIGHT
}

function extendBounds(bounds: L.LatLngBounds, layer: KMapLayer) {
  if (layer.image) {
    bounds.extend(layer.image.bounds[0])
    bounds.extend(layer.image.bounds[1])
    return
  }

  for (const point of layer.points) {
    if (isValidCoordinate(point.latitude, point.longitude)) {
      bounds.extend([point.latitude, point.longitude])
    }
  }
}

function orderLayersTree(layers: KMapLayer[], order: string[]): KMapLayer[] {
  const index = new Map(order.map((id, position) => [id, position]))
  const ids = new Set(layers.map((layer) => layer.id))
  const childrenByParent = new Map<string, KMapLayer[]>()
  const roots: KMapLayer[] = []

  for (const layer of layers) {
    if (layer.parentId && ids.has(layer.parentId)) {
      const siblings = childrenByParent.get(layer.parentId) ?? []
      siblings.push(layer)
      childrenByParent.set(layer.parentId, siblings)
    } else {
      roots.push(layer)
    }
  }

  const sortSiblings = (siblings: KMapLayer[]): KMapLayer[] =>
    siblings
      .map((layer, original) => ({ layer, original }))
      .sort((a, b) => {
        const ai = index.get(a.layer.id)
        const bi = index.get(b.layer.id)
        if (ai != null && bi != null) return ai - bi
        if (ai != null) return -1
        if (bi != null) return 1
        return a.original - b.original
      })
      .map((item) => item.layer)

  const out: KMapLayer[] = []

  const visit = (layer: KMapLayer) => {
    out.push(layer)
    for (const child of sortSiblings(childrenByParent.get(layer.id) ?? [])) visit(child)
  }

  for (const root of sortSiblings(roots)) visit(root)

  return out
}

function reorderSiblingLayers(
  layers: KMapLayer[],
  sourceId: string,
  targetId: string,
  before: boolean,
): string[] {
  const currentOrder = layers.map((layer) => layer.id)
  const byId = new Map(layers.map((layer) => [layer.id, layer]))
  const source = byId.get(sourceId)
  const target = byId.get(targetId)

  if (
    !source ||
    !target ||
    sourceId === targetId ||
    (source.parentId ?? '') !== (target.parentId ?? '')
  ) {
    return currentOrder
  }

  const childrenByParent = new Map<string, string[]>()

  for (const layer of layers) {
    const key = layer.parentId ?? ''
    const siblings = childrenByParent.get(key) ?? []
    siblings.push(layer.id)
    childrenByParent.set(key, siblings)
  }

  const siblings = childrenByParent.get(source.parentId ?? '') ?? []
  const moved = siblings.filter((id) => id !== sourceId)
  let insertAt = moved.indexOf(targetId)
  if (insertAt < 0) return currentOrder
  if (!before) insertAt += 1
  moved.splice(insertAt, 0, sourceId)
  childrenByParent.set(source.parentId ?? '', moved)

  const out: string[] = []
  const seen = new Set<string>()

  const visit = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    out.push(id)
    for (const childId of childrenByParent.get(id) ?? []) visit(childId)
  }

  for (const rootId of childrenByParent.get('') ?? []) visit(rootId)
  for (const layer of layers) visit(layer.id)

  return out
}

function resolveLayerShape(
  layer: KMapLayer,
  overrides: Record<string, string>,
  byId: Map<string, KMapLayer>,
): KMapShape {
  const own = overrides[layer.id]
  if (own) return normalizeShape(own)

  let current = layer
  let shape = layer.shape
  const seen = new Set<string>()

  while (current.parentId && !seen.has(current.parentId)) {
    seen.add(current.id)
    const parent = byId.get(current.parentId)
    if (!parent) break
    const parentOverride = overrides[parent.id]
    if (parentOverride) return normalizeShape(parentOverride)
    if (!shape && parent.shape) shape = parent.shape
    current = parent
  }

  return normalizeShape(shape)
}

function resolveLayerColors(
  layers: KMapLayer[],
  overrides: Record<string, string>,
): Map<string, string> {
  const byId = new Map(layers.map((layer) => [layer.id, layer]))
  const indexById = new Map(layers.map((layer, index) => [layer.id, index]))
  const out = new Map<string, string>()

  const baseColor = (layer: KMapLayer) =>
    normalizeHexColor(
      layer.color?.trim() ||
        MAP_LAYER_COLORS[(indexById.get(layer.id) ?? 0) % MAP_LAYER_COLORS.length] ||
        DEFAULT_MARKER_COLOR,
      DEFAULT_MARKER_COLOR,
    )

  for (const layer of layers) {
    const own = overrides[layer.id]?.trim()

    if (own) {
      out.set(layer.id, normalizeHexColor(own, DEFAULT_MARKER_COLOR))
      continue
    }

    if (!layer.parentId) {
      out.set(layer.id, baseColor(layer))
      continue
    }

    let current = layer
    let depth = 0
    const seen = new Set<string>()
    let resolved = ''

    while (current.parentId && !seen.has(current.parentId)) {
      seen.add(current.id)
      const parent = byId.get(current.parentId)
      if (!parent) break
      depth++
      const parentOwn = overrides[parent.id]?.trim()
      if (parentOwn) {
        resolved = shadeColor(parentOwn, depth)
        break
      }
      if (parent.color?.trim()) {
        resolved = shadeColor(parent.color, depth)
        break
      }
      current = parent
    }

    if (!resolved) {
      let root = layer
      const guard = new Set<string>()
      while (root.parentId && !guard.has(root.parentId)) {
        guard.add(root.id)
        const parent = byId.get(root.parentId)
        if (!parent) break
        root = parent
      }
      resolved = shadeColor(baseColor(root), depth)
    }

    out.set(layer.id, resolved)
  }

  return out
}

function useLeafletMap(options: {
  containerRef: RefObject<HTMLDivElement | null>
  center?: [number, number]
  zoom?: number
  tileUrl?: string
  attribution?: string
  persistenceKey?: string
  urlSync?: boolean
}) {
  const mapRef = useRef<L.Map | null>(null)
  const markersRef = useRef<L.LayerGroup | null>(null)
  const didFitRef = useRef(false)

  useEffect(() => {
    const container = options.containerRef.current

    if (!container) return

    const saved = readSavedMapView(options.persistenceKey)
    const urlView = options.urlSync === false ? null : readMapUrlView()
    const initialView = urlView ?? saved
    const center = initialView?.center ?? resolveCenter(options.center)
    const map = L.map(container, { center, zoom: clampZoom(initialView?.zoom ?? options.zoom) })
    const tileUrl = options.tileUrl?.trim() || DEFAULT_TILE_URL
    const attribution = options.attribution?.trim() || DEFAULT_ATTRIBUTION
    L.tileLayer(tileUrl, { attribution, maxZoom: MAX_ZOOM }).addTo(map)
    const markers = L.layerGroup().addTo(map)
    const persistView = () => {
      const current = map.getCenter()
      const centerPoint: [number, number] = [current.lat, current.lng]

      if (options.persistenceKey) {
        writeSavedMapView(options.persistenceKey, centerPoint, map.getZoom())
      }

      if (options.urlSync !== false) {
        writeMapUrlView(centerPoint, map.getZoom())
      }
    }
    map.on('moveend zoomend', persistView)
    mapRef.current = map
    markersRef.current = markers
    didFitRef.current = initialView !== null

    let observer: ResizeObserver | null = null

    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => map.invalidateSize())
      observer.observe(container)
    }

    return () => {
      observer?.disconnect()
      map.remove()
      mapRef.current = null
      markersRef.current = null
    }
    // Leaflet owns this DOM container; recreate only when tile configuration changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    options.containerRef,
    options.tileUrl,
    options.attribution,
    options.persistenceKey,
    options.urlSync,
  ])

  return { mapRef, markersRef, didFitRef }
}

function attachmentToLayer(attachment: MapAttachment): KMapLayer | null {
  const id = `${ATTACHMENT_LAYER_PREFIX}${attachment.id}`
  const common = {
    id,
    label: attachment.name || attachment.sourceName || id,
    color: attachment.color?.trim() || undefined,
    shape: normalizeShape(attachment.shape),
    visible: attachment.visible !== false,
    editable: true,
    removable: true,
  }

  if (attachment.kind === 'image') {
    const bounds = attachmentBounds(attachment)

    if (!bounds) return null

    return {
      ...common,
      points: [],
      image: {
        url: attachment.data,
        bounds: [
          [bounds.south, bounds.west],
          [bounds.north, bounds.east],
        ],
        opacity:
          attachment.opacity != null && Number.isFinite(Number(attachment.opacity))
            ? Number(attachment.opacity)
            : DEFAULT_IMAGE_OPACITY,
      },
    }
  }

  const points = parseAttachmentPoints(attachment.data).map((point, index) => ({
    id: `${id}:${index}`,
    latitude: point.latitude,
    longitude: point.longitude,
    label: point.label,
    title: point.title,
    popup: point.popup,
  }))

  return { ...common, points }
}

/** Generic Leaflet map with toggleable point/image layers and map attachments. */
export function KMap(props: KMapProps) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const containerRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pointClickRef = useRef(props.onPointClick)
  pointClickRef.current = props.onPointClick
  const attachmentMapKey = (props.attachmentMapKey ?? props.persistenceKey)?.trim() ?? ''
  const attachmentsEnabled = Boolean(attachmentMapKey) && props.attachments !== false
  const [visibilityOverrides, setVisibilityOverrides] = useState<Record<string, boolean>>(() =>
    props.url === false ? {} : readMapUrlLayerOverrides(),
  )
  const [colorOverrides, setColorOverrides] = useState<Record<string, string>>(() =>
    props.url === false ? {} : readMapUrlColorOverrides(),
  )
  const [shapeOverrides, setShapeOverrides] = useState<Record<string, string>>(() =>
    props.url === false ? {} : readMapUrlShapeOverrides(),
  )
  const [orderOverrides, setOrderOverrides] = useState<string[]>(() =>
    props.url === false ? [] : readMapUrlOrder(),
  )
  const [pointScale, setPointScale] = useState(() =>
    props.url === false ? 1 : readMapUrlPointScale(),
  )
  const [attachments, setAttachments] = useState<MapAttachment[]>([])
  const [attachmentRevision, setAttachmentRevision] = useState(0)
  const [attachmentError, setAttachmentError] = useState('')
  const [pendingImport, setPendingImport] = useState<ParsedMapFile | null>(null)
  const [editingAttachment, setEditingAttachment] = useState<MapAttachment | null>(null)

  const { mapRef, markersRef, didFitRef } = useLeafletMap({
    containerRef,
    center: props.center,
    zoom: props.zoom,
    tileUrl: props.tileUrl,
    attribution: props.attribution,
    persistenceKey: props.persistenceKey,
    urlSync: props.url,
  })

  useEffect(() => {
    if (!attachmentsEnabled) {
      setAttachments([])
      return
    }

    let cancelled = false

    void listMapAttachments(attachmentMapKey)
      .then((items) => {
        if (cancelled) return
        setAttachments(items)
        setAttachmentError('')
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setAttachmentError(error instanceof Error ? error.message : String(error))
      })

    return () => {
      cancelled = true
    }
  }, [attachmentMapKey, attachmentsEnabled, attachmentRevision])

  useEffect(() => {
    if (props.url === false) return

    const sync = () => {
      setVisibilityOverrides(readMapUrlLayerOverrides())
      setColorOverrides(readMapUrlColorOverrides())
      setShapeOverrides(readMapUrlShapeOverrides())
      setOrderOverrides(readMapUrlOrder())
      setPointScale(readMapUrlPointScale())
    }

    window.addEventListener(MAP_LEGEND_STATE_EVENT, sync)
    return () => window.removeEventListener(MAP_LEGEND_STATE_EVENT, sync)
  }, [props.url])

  const attachmentLayers = useMemo(
    () =>
      attachments
        .map(attachmentToLayer)
        .filter((layer): layer is KMapLayer => layer !== null),
    [attachments],
  )
  const allLayers = useMemo(
    () => [...props.layers, ...attachmentLayers],
    [props.layers, attachmentLayers],
  )
  const orderedLayers = useMemo(
    () => orderLayersTree(allLayers, orderOverrides),
    [allLayers, orderOverrides],
  )
  const layersById = useMemo(
    () => new Map(allLayers.map((layer) => [layer.id, layer])),
    [allLayers],
  )
  const layerColors = useMemo(
    () => resolveLayerColors(orderedLayers, colorOverrides),
    [orderedLayers, colorOverrides],
  )
  const layerShapes = useMemo(() => {
    const shapes = new Map<string, KMapShape>()
    for (const layer of orderedLayers) {
      shapes.set(layer.id, resolveLayerShape(layer, shapeOverrides, layersById))
    }
    return shapes
  }, [orderedLayers, shapeOverrides, layersById])
  const storageKey = (props.persistenceKey || attachmentMapKey || 'map').trim() || 'map'

  const isLayerVisible = useCallback(
    (layer: KMapLayer) => {
      let current: KMapLayer | undefined = layer
      const seen = new Set<string>()

      while (current) {
        if (seen.has(current.id)) break
        seen.add(current.id)
        const visible = visibilityOverrides[current.id] ?? current.visible !== false
        if (!visible) return false
        current = current.parentId ? layersById.get(current.parentId) : undefined
      }

      return true
    },
    [visibilityOverrides, layersById],
  )

  const resetView = useCallback(() => {
    const map = mapRef.current

    if (!map) return

    clearSavedMapView(props.persistenceKey)

    if (props.url !== false) {
      clearMapUrlView()
    }

    const bounds = L.latLngBounds([])

    for (const layer of orderedLayers) {
      if (!isLayerVisible(layer)) continue
      extendBounds(bounds, layer)
    }

    map.invalidateSize()

    if (bounds.isValid()) {
      didFitRef.current = true
      map.fitBounds(bounds.pad(AUTO_FIT_PADDING_RATIO), {
        maxZoom: AUTO_FIT_MAX_ZOOM,
        animate: false,
      })
      return
    }

    didFitRef.current = false
    map.setView(resolveCenter(props.center), clampZoom(props.zoom), { animate: false })
  }, [
    props.persistenceKey,
    props.url,
    props.center,
    props.zoom,
    orderedLayers,
    isLayerVisible,
    mapRef,
    didFitRef,
  ])

  const { onLayerVisibilityChange } = props
  const toggleLayer = useCallback(
    (layerId: string, visible: boolean) => {
      const next = { ...visibilityOverrides, [layerId]: visible }

      if (visible) {
        let current = layersById.get(layerId)

        while (current?.parentId) {
          next[current.parentId] = true
          current = layersById.get(current.parentId)
        }
      }

      const activeIds = new Set(allLayers.map((layer) => layer.id))
      const pruned = Object.fromEntries(
        Object.entries(next).filter(([id]) => activeIds.has(id)),
      )

      setVisibilityOverrides(pruned)

      if (props.url !== false) {
        writeMapUrlLayerOverrides(pruned)
      }

      onLayerVisibilityChange?.(layerId, visible)
    },
    [visibilityOverrides, allLayers, layersById, props.url, onLayerVisibilityChange],
  )

  const changeLayerColor = useCallback(
    (layerId: string, color: string) => {
      const next = { ...colorOverrides, [layerId]: color }
      const activeIds = new Set(allLayers.map((layer) => layer.id))
      const pruned = Object.fromEntries(
        Object.entries(next).filter(([id]) => activeIds.has(id)),
      )

      setColorOverrides(pruned)

      if (props.url !== false) {
        writeMapUrlColorOverrides(pruned)
      }
    },
    [colorOverrides, allLayers, props.url],
  )

  const changeLayerShape = useCallback(
    (layerId: string, shape: string) => {
      const next = { ...shapeOverrides, [layerId]: shape }
      const activeIds = new Set(allLayers.map((layer) => layer.id))
      const pruned = Object.fromEntries(
        Object.entries(next).filter(([id]) => activeIds.has(id)),
      )

      setShapeOverrides(pruned)

      if (props.url !== false) {
        writeMapUrlShapeOverrides(pruned)
      }
    },
    [shapeOverrides, allLayers, props.url],
  )

  const changePointScale = useCallback(
    (scale: number) => {
      setPointScale(scale)

      if (props.url !== false) {
        writeMapUrlPointScale(scale)
      }
    },
    [props.url],
  )

  const resetLegend = useCallback(() => {
    setColorOverrides({})
    setShapeOverrides({})
    setOrderOverrides([])
    setPointScale(1)

    if (props.url !== false) {
      writeMapUrlColorOverrides({})
      writeMapUrlShapeOverrides({})
      writeMapUrlOrder([])
      writeMapUrlPointScale(1)
    }
  }, [props.url])

  const reorderLayers = useCallback(
    (sourceId: string, targetId: string, before: boolean) => {
      const next = reorderSiblingLayers(orderedLayers, sourceId, targetId, before)
      if (next.length === 0) return
      setOrderOverrides(next)

      if (props.url !== false) {
        writeMapUrlOrder(next)
      }
    },
    [orderedLayers, props.url],
  )

  const removeImportedLayer = useCallback(
    async (layer: KMapLayer) => {
      if (props.onRemoveLayer) {
        props.onRemoveLayer(layer)
        return
      }

      if (!layer.removable || !layer.id.startsWith(ATTACHMENT_LAYER_PREFIX)) return

      const attachmentId = layer.id.slice(ATTACHMENT_LAYER_PREFIX.length)

      try {
        await deleteMapAttachment(attachmentId)
        setAttachments((prev) => prev.filter((item) => item.id !== attachmentId))
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error), 'danger')
      }
    },
    [props.onRemoveLayer],
  )

  async function deleteAllCustomLayers() {
    if (attachments.length === 0) return

    const confirmed = await requestConfirm({
      title: tr('k.map.delete_all.title', 'Delete all custom layers?'),
      message: tr(
        'k.map.delete_all.message',
        'All imported layers for this map will be removed.',
      ),
      confirmLabel: tr('k.map.delete_all.confirm', 'Delete all'),
      cancelLabel: tr('k.map.edit.cancel', 'Cancel'),
      destructive: true,
    })

    if (!confirmed) return

    try {
      await Promise.all(attachments.map((attachment) => deleteMapAttachment(attachment.id)))
      setAttachments([])
      setAttachmentRevision((revision) => revision + 1)
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'danger')
      setAttachmentRevision((revision) => revision + 1)
    }
  }

  function handleEditLayer(layer: KMapLayer) {
    if (!layer.id.startsWith(ATTACHMENT_LAYER_PREFIX)) return
    const attachmentId = layer.id.slice(ATTACHMENT_LAYER_PREFIX.length)
    const attachment = attachments.find((item) => item.id === attachmentId)
    if (attachment) setEditingAttachment(attachment)
  }

  async function saveAttachmentEdit(patch: Parameters<typeof updateMapAttachment>[1]) {
    if (!editingAttachment) return
    await updateMapAttachment(editingAttachment.id, patch)
    setEditingAttachment(null)
    setAttachmentRevision((revision) => revision + 1)
  }

  async function handleFileSelected(file: File) {
    try {
      const parsed = await parseMapFile(file)
      setPendingImport(parsed)
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'danger')
    }
  }

  function currentImportBounds(): MapAttachmentBounds | null {
    const map = mapRef.current

    if (!map) return null

    const bounds = map.getBounds()
    const clamp = (value: number, min: number, max: number) =>
      Math.min(max, Math.max(min, value))
    const north = clamp(bounds.getNorth(), -MAX_IMAGE_LATITUDE, MAX_IMAGE_LATITUDE)
    const south = clamp(bounds.getSouth(), -MAX_IMAGE_LATITUDE, MAX_IMAGE_LATITUDE)
    const east = clamp(bounds.getEast(), -180, 180)
    const west = clamp(bounds.getWest(), -180, 180)

    if (north <= south || east <= west) return null

    return { north, south, east, west }
  }

  async function saveImport(payload: MapImportPayload) {
    if (!attachmentMapKey) {
      throw new Error('Map attachments are not configured for this map')
    }

    await createMapAttachment({
      mapKey: attachmentMapKey,
      name: payload.name,
      kind: payload.kind,
      format: payload.format,
      sourceName: payload.sourceName,
      data: payload.data,
      file: payload.file,
      pointCount: payload.pointCount,
      north: payload.north,
      south: payload.south,
      east: payload.east,
      west: payload.west,
      color: payload.color,
      shape: payload.shape,
      visible: true,
      sequence: (attachments.length + 1) * 10,
    })
    setPendingImport(null)
    setAttachmentRevision((revision) => revision + 1)
  }

  useEffect(() => {
    const map = mapRef.current
    const markers = markersRef.current

    if (!map || !markers) return

    markers.clearLayers()
    const bounds = L.latLngBounds([])

    orderedLayers.forEach((layer, index) => {
      if (!isLayerVisible(layer)) return

      if (layer.image) {
        const overlay = L.imageOverlay(
          layer.image.url,
          L.latLngBounds(layer.image.bounds),
          { opacity: layer.image.opacity ?? DEFAULT_IMAGE_OPACITY },
        )
        const label = translateOr(i18n.t, [layer.labelKey ?? ''], layer.label || layer.id)

        if (label) overlay.bindTooltip(escapeHtml(label), { direction: 'top' })
        overlay.addTo(markers)
        extendBounds(bounds, layer)
        return
      }

      const color = layerColors.get(layer.id) || layerColor(layer, index)
      const shape = layerShapes.get(layer.id) ?? normalizeShape(layer.shape)

      for (const point of layer.points) {
        if (!isValidCoordinate(point.latitude, point.longitude)) continue

        const latlng: [number, number] = [point.latitude, point.longitude]
        const marker = L.marker(latlng, {
          icon: markerIcon(shape, point.color?.trim() || color, pointScale),
          riseOnHover: true,
        })
        const label = point.title || point.label || point.id

        if (label) {
          marker.bindTooltip(escapeHtml(label), { direction: 'top', offset: [0, -4] })
        }

        const popup = markerPopupHtml(point)

        if (popup) marker.bindPopup(popup)

        marker.on('click', () => pointClickRef.current?.(point, layer))
        marker.addTo(markers)
        bounds.extend(latlng)
      }
    })

    if (props.autoFit === false || didFitRef.current || !bounds.isValid()) return

    didFitRef.current = true
    map.invalidateSize()
    map.fitBounds(bounds.pad(AUTO_FIT_PADDING_RATIO), {
      maxZoom: AUTO_FIT_MAX_ZOOM,
      animate: false,
    })
  }, [
    orderedLayers,
    layerColors,
    layerShapes,
    pointScale,
    props.autoFit,
    isLayerVisible,
    mapRef,
    markersRef,
    didFitRef,
    i18n,
  ])

  const layerEntries = useMemo(
    () =>
      orderedLayers.map((layer, index) => ({
        layer,
        color: layerColors.get(layer.id) || layerColor(layer, index),
        shape: layerShapes.get(layer.id) ?? normalizeShape(layer.shape),
        label: layer.label || layer.id,
        visible: isLayerVisible(layer),
      })),
    [orderedLayers, layerColors, layerShapes, isLayerVisible],
  )
  const showLayerPanel =
    props.showLayerPanel !== false && (layerEntries.length > 0 || attachmentsEnabled)

  return (
    <>
      <div
        className={cn(
          'kg-map relative isolate z-0 overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)]',
          props.className,
        )}
        style={{ height: resolveHeight(props.height) }}
      >
        <div ref={containerRef} className="h-full w-full" />

        {props.showResetButton !== false ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="absolute top-3 left-14 z-[1000] h-8 px-2 shadow-[var(--kg-shadow-sm)]"
            onClick={resetView}
            aria-label={tr('k.map.reset_view', 'Reset view')}
            title={tr('k.map.reset_view', 'Reset view')}
          >
            <LocateFixed className="size-4" aria-hidden />
          </Button>
        ) : null}

        {showLayerPanel ? (
          <MapLegend
            entries={layerEntries}
            title={props.layerPanelTitle ?? tr('k.map.layers', 'Layers')}
            storageKey={storageKey}
            attachmentsEnabled={attachmentsEnabled}
            attachmentError={attachmentError}
            customLayerCount={attachments.length}
            pointScale={pointScale}
            onPointScaleChange={changePointScale}
            onToggle={toggleLayer}
            onColorChange={changeLayerColor}
            onShapeChange={changeLayerShape}
            onResetLegend={resetLegend}
            onDeleteAllCustomLayers={() => void deleteAllCustomLayers()}
            onEdit={handleEditLayer}
            onRemove={(layer) => void removeImportedLayer(layer)}
            onFileSelected={(file) => void handleFileSelected(file)}
            onReorder={reorderLayers}
          />
        ) : null}
      </div>

      {editingAttachment ? (
        <MapAttachmentEditDialog
          key={editingAttachment.id}
          attachment={editingAttachment}
          initialBounds={currentImportBounds()}
          onClose={() => setEditingAttachment(null)}
          onSave={saveAttachmentEdit}
        />
      ) : null}

      {pendingImport ? (
        <MapImportDialog
          key={`${pendingImport.sourceName}:${pendingImport.kind}`}
          parsed={pendingImport}
          initialBounds={currentImportBounds()}
          onClose={() => setPendingImport(null)}
          onSave={saveImport}
        />
      ) : null}
    </>
  )
}
