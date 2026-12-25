const MAP_LAT_PARAM = 'mapLat'
const MAP_LNG_PARAM = 'mapLng'
const MAP_ZOOM_PARAM = 'mapZoom'
const MAP_LAYERS_PARAM = 'mapLayers'
const MAP_COLORS_PARAM = 'mapColors'
const MAP_ORDER_PARAM = 'mapOrder'
const MAX_ZOOM = 19
const MIN_LATITUDE = -90
const MAX_LATITUDE = 90
const MIN_LONGITUDE = -180
const MAX_LONGITUDE = 180

export type MapUrlView = {
  center: [number, number]
  zoom: number
}

function updateSearchParams(mutate: (params: URLSearchParams) => void) {
  if (typeof window === 'undefined') return

  const url = new URL(window.location.href)
  mutate(url.searchParams)
  const next = `${url.pathname}${url.search}${url.hash}`
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`

  if (next !== current) {
    window.history.replaceState(window.history.state, '', next)
  }
}

function parseNumber(raw: string | null): number | null {
  if (raw == null || raw.trim() === '') return null

  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

export function readMapUrlView(): MapUrlView | null {
  if (typeof window === 'undefined') return null

  const params = new URLSearchParams(window.location.search)
  const latitude = parseNumber(params.get(MAP_LAT_PARAM))
  const longitude = parseNumber(params.get(MAP_LNG_PARAM))
  const zoom = parseNumber(params.get(MAP_ZOOM_PARAM))

  if (
    latitude == null ||
    longitude == null ||
    zoom == null ||
    latitude < MIN_LATITUDE ||
    latitude > MAX_LATITUDE ||
    longitude < MIN_LONGITUDE ||
    longitude > MAX_LONGITUDE ||
    zoom < 0 ||
    zoom > MAX_ZOOM
  ) {
    return null
  }

  return { center: [latitude, longitude], zoom: Math.round(zoom) }
}

export function writeMapUrlView(center: [number, number], zoom: number) {
  updateSearchParams((params) => {
    params.set(MAP_LAT_PARAM, center[0].toFixed(6))
    params.set(MAP_LNG_PARAM, center[1].toFixed(6))
    params.set(MAP_ZOOM_PARAM, String(Math.round(zoom)))
  })
}

export function clearMapUrlView() {
  updateSearchParams((params) => {
    params.delete(MAP_LAT_PARAM)
    params.delete(MAP_LNG_PARAM)
    params.delete(MAP_ZOOM_PARAM)
  })
}

export function readMapUrlLayerOverrides(): Record<string, boolean> {
  if (typeof window === 'undefined') return {}

  const raw = new URLSearchParams(window.location.search).get(MAP_LAYERS_PARAM)
  if (!raw) return {}

  try {
    const parsed = JSON.parse(raw) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}

    const out: Record<string, boolean> = {}

    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') out[id] = value
    }

    return out
  } catch {
    return {}
  }
}

export function writeMapUrlLayerOverrides(overrides: Record<string, boolean>) {
  updateSearchParams((params) => {
    const entries = Object.entries(overrides)

    if (entries.length === 0) {
      params.delete(MAP_LAYERS_PARAM)
      return
    }

    params.set(MAP_LAYERS_PARAM, JSON.stringify(Object.fromEntries(entries)))
  })
}

export function readMapUrlColorOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {}

  const raw = new URLSearchParams(window.location.search).get(MAP_COLORS_PARAM)
  if (!raw) return {}

  try {
    const parsed = JSON.parse(raw) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}

    const out: Record<string, string> = {}

    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) out[id] = value.trim()
    }

    return out
  } catch {
    return {}
  }
}

export function writeMapUrlColorOverrides(overrides: Record<string, string>) {
  updateSearchParams((params) => {
    const entries = Object.entries(overrides)

    if (entries.length === 0) {
      params.delete(MAP_COLORS_PARAM)
      return
    }

    params.set(MAP_COLORS_PARAM, JSON.stringify(Object.fromEntries(entries)))
  })
}

export function readMapUrlOrder(): string[] {
  if (typeof window === 'undefined') return []

  const raw = new URLSearchParams(window.location.search).get(MAP_ORDER_PARAM)
  if (!raw) return []

  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
  } catch {
    return []
  }
}

export function writeMapUrlOrder(order: string[]) {
  updateSearchParams((params) => {
    if (order.length === 0) {
      params.delete(MAP_ORDER_PARAM)
      return
    }

    params.set(MAP_ORDER_PARAM, JSON.stringify(order))
  })
}

const MAP_SHAPES_PARAM = 'mapShapes'
const MAP_POINT_SCALE_PARAM = 'mapPointScale'
export const MAP_POINT_SCALE_MIN = 0.5
export const MAP_POINT_SCALE_MAX = 4

export const MAP_LEGEND_STATE_EVENT = 'kaizengo:map-legend-state'

export type MapLegendStateSnapshot = {
  layers: Record<string, boolean>
  colors: Record<string, string>
  shapes: Record<string, string>
  order: string[]
  pointScale: number
}

export function readMapUrlShapeOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {}

  const raw = new URLSearchParams(window.location.search).get(MAP_SHAPES_PARAM)
  if (!raw) return {}

  try {
    const parsed = JSON.parse(raw) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}

    const out: Record<string, string> = {}

    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) out[id] = value.trim()
    }

    return out
  } catch {
    return {}
  }
}

export function writeMapUrlShapeOverrides(overrides: Record<string, string>) {
  updateSearchParams((params) => {
    const entries = Object.entries(overrides)

    if (entries.length === 0) {
      params.delete(MAP_SHAPES_PARAM)
      return
    }

    params.set(MAP_SHAPES_PARAM, JSON.stringify(Object.fromEntries(entries)))
  })
}

export function readMapUrlPointScale(): number {
  if (typeof window === 'undefined') return 1

  const raw = new URLSearchParams(window.location.search).get(MAP_POINT_SCALE_PARAM)
  if (raw == null || raw.trim() === '') return 1

  const value = Number(raw)
  if (!Number.isFinite(value)) return 1

  return Math.min(MAP_POINT_SCALE_MAX, Math.max(MAP_POINT_SCALE_MIN, value))
}

export function writeMapUrlPointScale(scale: number) {
  updateSearchParams((params) => {
    if (!Number.isFinite(scale) || Math.abs(scale - 1) < 0.001) {
      params.delete(MAP_POINT_SCALE_PARAM)
      return
    }

    params.set(MAP_POINT_SCALE_PARAM, String(Number(scale.toFixed(2))))
  })
}

export function readMapLegendStateSnapshot(): MapLegendStateSnapshot {
  return {
    layers: readMapUrlLayerOverrides(),
    colors: readMapUrlColorOverrides(),
    shapes: readMapUrlShapeOverrides(),
    order: readMapUrlOrder(),
    pointScale: readMapUrlPointScale(),
  }
}

export function serializeMapLegendState(): string {
  return JSON.stringify(readMapLegendStateSnapshot())
}

export function applyMapLegendState(raw?: string | null) {
  if (!raw?.trim()) return

  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    return
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return

  const source = parsed as Record<string, unknown>
  const snapshot: MapLegendStateSnapshot = {
    layers: {},
    colors: {},
    shapes: {},
    order: [],
    pointScale: 1,
  }

  if (source.layers && typeof source.layers === 'object' && !Array.isArray(source.layers)) {
    for (const [id, value] of Object.entries(source.layers as Record<string, unknown>)) {
      if (typeof value === 'boolean') snapshot.layers[id] = value
    }
  }

  if (source.colors && typeof source.colors === 'object' && !Array.isArray(source.colors)) {
    for (const [id, value] of Object.entries(source.colors as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) snapshot.colors[id] = value.trim()
    }
  }

  if (source.shapes && typeof source.shapes === 'object' && !Array.isArray(source.shapes)) {
    for (const [id, value] of Object.entries(source.shapes as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim()) snapshot.shapes[id] = value.trim()
    }
  }

  if (Array.isArray(source.order)) {
    snapshot.order = source.order.filter(
      (item): item is string => typeof item === 'string' && item.trim() !== '',
    )
  }

  if (typeof source.pointScale === 'number' && Number.isFinite(source.pointScale)) {
    snapshot.pointScale = Math.min(
      MAP_POINT_SCALE_MAX,
      Math.max(MAP_POINT_SCALE_MIN, source.pointScale),
    )
  }

  writeMapUrlLayerOverrides(snapshot.layers)
  writeMapUrlColorOverrides(snapshot.colors)
  writeMapUrlShapeOverrides(snapshot.shapes)
  writeMapUrlOrder(snapshot.order)
  writeMapUrlPointScale(snapshot.pointScale)

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MAP_LEGEND_STATE_EVENT))
  }
}
