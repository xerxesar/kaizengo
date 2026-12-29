import {
  createModelRecord,
  deleteModelRecord,
  fetchModelViews,
  listModelRecordsPage,
  updateModelRecord,
  type ModelRecord,
} from '@/lib/model-client'
import { deleteStorageFile, uploadStorageFile } from '@/lib/storage'
import type { KMapShape } from './KMap'

const MAP_ATTACHMENT_APP = 'maps'
const MAP_ATTACHMENT_MODEL = 'attachment'
const ATTACHMENT_SELECTION_FIELDS = [
  'id',
  'mapKey',
  'name',
  'kind',
  'format',
  'sourceName',
  'data',
  'pointCount',
  'north',
  'south',
  'east',
  'west',
  'color',
  'opacity',
  'controlPoints',
  'shape',
  'visible',
  'sequence',
]
const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024
const MAX_POINT_FILE_BYTES = 10 * 1024 * 1024
const MAX_LATITUDE = 90
const MAX_LONGITUDE = 180
const IMAGE_FORMATS = ['png', 'jpg', 'jpeg', 'webp', 'gif']
const DEFAULT_IMPORT_COLOR = '#2563eb'

export type MapAttachmentKind = 'points' | 'image'

export type MapAttachment = {
  id: string
  mapKey: string
  name: string
  kind: MapAttachmentKind
  format?: string | null
  sourceName?: string | null
  data: string
  pointCount?: number | null
  north?: number | null
  south?: number | null
  east?: number | null
  west?: number | null
  color?: string | null
  opacity?: number | null
  controlPoints?: string | null
  shape?: string | null
  visible?: boolean | null
  sequence?: number | null
}

export type MapControlPoint = {
  x: number
  y: number
  latitude: number
  longitude: number
}

export type MapAttachmentInput = {
  mapKey: string
  name: string
  kind: MapAttachmentKind
  format: string
  sourceName: string
  data: string
  /** Image upload source; stored in the central storage app. */
  file?: File
  pointCount: number
  north?: number
  south?: number
  east?: number
  west?: number
  color?: string
  opacity?: number
  controlPoints?: MapControlPoint[]
  shape?: MapAttachmentShape
  visible?: boolean
  sequence?: number
}

export type MapAttachmentUpdateInput = {
  name?: string
  color?: string
  shape?: MapAttachmentShape
  opacity?: number
  north?: number
  south?: number
  east?: number
  west?: number
  controlPoints?: MapControlPoint[]
}

export type MapAttachmentShape = KMapShape

export type ImportedMapPoint = {
  latitude: number
  longitude: number
  label?: string
  title?: string
  popup?: string
}

export type ParsedMapFile =
  | {
      kind: 'points'
      format: string
      sourceName: string
      defaultName: string
      points: ImportedMapPoint[]
    }
  | {
      kind: 'image'
      format: string
      sourceName: string
      defaultName: string
      dataUrl: string
      file: File
    }

type GeoJsonFeature = {
  properties: Record<string, unknown>
  id?: unknown
  geometry: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validLatLon(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -MAX_LATITUDE &&
    latitude <= MAX_LATITUDE &&
    longitude >= -MAX_LONGITUDE &&
    longitude <= MAX_LONGITUDE
  )
}

function parseCoordinate(value: unknown): number | null {
  if (value == null || String(value).trim() === '') return null

  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function fileBaseName(name: string): string {
  const trimmed = name.trim()
  const withoutExtension = trimmed.replace(/\.[^.]+$/, '')
  return withoutExtension || trimmed || 'Map layer'
}

function fileExtension(name: string): string {
  const match = /\.([^.]+)$/.exec(name.trim().toLowerCase())
  return match ? match[1] : ''
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) resolve(reader.result)
      else reject(new Error('Could not read image file'))
    }
    reader.onerror = () => reject(new Error('Could not read image file'))
    reader.readAsDataURL(file)
  })
}

function parseDelimitedRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }

      continue
    }

    if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++

      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }

  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }

  return rows.filter((item) => item.some((value) => value.trim() !== ''))
}

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function parseCsvPoints(text: string): ImportedMapPoint[] {
  const rows = parseDelimitedRows(text.replace(/^\uFEFF/, ''))

  if (rows.length < 2) {
    throw new Error('CSV must have a header row and at least one data row')
  }

  const headers = rows[0].map((header) => header.trim())
  const normalized = headers.map(normalizeHeader)
  const latIndex = normalized.findIndex((header) => ['lat', 'latitude', 'y'].includes(header))
  const lonIndex = normalized.findIndex((header) =>
    ['lon', 'lng', 'long', 'longitude', 'x'].includes(header),
  )
  const labelIndex = normalized.findIndex((header) => ['label', 'name', 'title'].includes(header))

  if (latIndex < 0 || lonIndex < 0) {
    throw new Error('CSV must include latitude and longitude columns (lat/lon/latitude/longitude)')
  }

  const points: ImportedMapPoint[] = []

  for (const row of rows.slice(1)) {
    const latitude = parseCoordinate(row[latIndex])
    const longitude = parseCoordinate(row[lonIndex])

    if (latitude == null || longitude == null || !validLatLon(latitude, longitude)) continue

    const index = points.length + 1
    const rawLabel = labelIndex >= 0 ? String(row[labelIndex] ?? '').trim() : ''
    const label = rawLabel || `Point ${index}`
    const title = rawLabel || label
    const popup = headers
      .map((header, column) => {
        const value = String(row[column] ?? '').trim()
        return value ? `${header || `Column ${column + 1}`}: ${value}` : ''
      })
      .filter(Boolean)
      .join('\n')

    points.push({ latitude, longitude, label, title, popup })
  }

  if (points.length === 0) {
    throw new Error('No valid latitude/longitude rows found in CSV')
  }

  return points
}

function firstText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key]

    if (value != null && String(value).trim() !== '') return String(value).trim()
  }

  return ''
}

function propertiesToPopup(properties: Record<string, unknown>): string {
  return Object.entries(properties)
    .map(([key, value]) => {
      if (value == null || typeof value === 'object') return ''
      const text = String(value).trim()
      if (!text) return ''
      const label = key
        .replace(/[_-]+/g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/^\w/, (char) => char.toUpperCase())
      return `${label}: ${text}`
    })
    .filter(Boolean)
    .join('\n')
}

function parseGeoJsonPoints(text: string): ImportedMapPoint[] {
  let root: unknown

  try {
    root = JSON.parse(text)
  } catch {
    throw new Error('Invalid GeoJSON file')
  }

  const features: GeoJsonFeature[] = []

  const collectFeature = (item: unknown) => {
    if (!isRecord(item)) return
    const type = String(item.type ?? '')

    if (type === 'FeatureCollection' && Array.isArray(item.features)) {
      item.features.forEach(collectFeature)
      return
    }

    if (type === 'Feature') {
      features.push({
        properties: isRecord(item.properties) ? item.properties : {},
        id: item.id,
        geometry: item.geometry,
      })
      return
    }

    if (type) {
      features.push({ properties: {}, geometry: item })
    }
  }

  if (Array.isArray(root)) root.forEach(collectFeature)
  else collectFeature(root)

  const points: ImportedMapPoint[] = []
  let pointIndex = 0

  const addCoordinate = (
    coordinate: unknown[],
    properties: Record<string, unknown>,
    featureId: unknown,
  ) => {
    const longitude = parseCoordinate(coordinate[0])
    const latitude = parseCoordinate(coordinate[1])

    if (latitude == null || longitude == null || !validLatLon(latitude, longitude)) return

    pointIndex++
    const idText = featureId == null ? '' : String(featureId).trim()
    const label =
      firstText(properties, ['label', 'name', 'title']) || idText || `Point ${pointIndex}`
    const title = firstText(properties, ['title', 'name']) || label

    points.push({
      latitude,
      longitude,
      label,
      title,
      popup: propertiesToPopup(properties),
    })
  }

  const collectGeometry = (
    geometry: unknown,
    properties: Record<string, unknown>,
    featureId: unknown,
  ) => {
    if (!isRecord(geometry)) return
    const type = String(geometry.type ?? '')

    if (type === 'Point' && Array.isArray(geometry.coordinates)) {
      addCoordinate(geometry.coordinates, properties, featureId)
      return
    }

    if (type === 'MultiPoint' && Array.isArray(geometry.coordinates)) {
      for (const coordinate of geometry.coordinates) {
        if (Array.isArray(coordinate)) addCoordinate(coordinate, properties, featureId)
      }
      return
    }

    if (type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
      for (const child of geometry.geometries) collectGeometry(child, properties, featureId)
    }
  }

  for (const feature of features) {
    collectGeometry(feature.geometry, feature.properties, feature.id)
  }

  if (points.length === 0) {
    throw new Error('No point features found in GeoJSON (Point and MultiPoint are supported)')
  }

  return points
}

/** Parse an imported image or point-set file into a normalized import payload. */
export async function parseMapFile(file: File): Promise<ParsedMapFile> {
  const name = file.name
  const extension = fileExtension(name)
  const mime = file.type.toLowerCase()
  const defaultName = fileBaseName(name)

  if (mime.startsWith('image/') || IMAGE_FORMATS.includes(extension)) {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) {
      throw new Error('Unsupported image format. Use PNG, JPEG, WebP, or GIF.')
    }

    if (file.size > MAX_IMAGE_FILE_BYTES) {
      throw new Error('Image is too large (max 8 MB).')
    }

    return {
      kind: 'image',
      format: extension || mime.replace('image/', ''),
      sourceName: name,
      defaultName,
      dataUrl: await readAsDataUrl(file),
      file,
    }
  }

  if (file.size > MAX_POINT_FILE_BYTES) {
    throw new Error('Point file is too large (max 10 MB).')
  }

  if (extension === 'geojson' || extension === 'json' || mime.includes('geo+json')) {
    const points = parseGeoJsonPoints(await file.text())
    return { kind: 'points', format: 'geojson', sourceName: name, defaultName, points }
  }

  if (extension === 'csv' || mime === 'text/csv') {
    const points = parseCsvPoints(await file.text())
    return { kind: 'points', format: 'csv', sourceName: name, defaultName, points }
  }

  throw new Error('Unsupported file format. Use PNG/JPEG/WebP/GIF images, GeoJSON, or CSV.')
}

function normalizeAttachment(record: ModelRecord): MapAttachment {
  return {
    id: String(record.id),
    mapKey: String(record.mapKey ?? ''),
    name: String(record.name ?? ''),
    kind: record.kind === 'image' ? 'image' : 'points',
    format: record.format == null ? null : String(record.format),
    sourceName: record.sourceName == null ? null : String(record.sourceName),
    data: String(record.data ?? ''),
    pointCount: record.pointCount == null ? 0 : Number(record.pointCount),
    north: record.north == null ? null : Number(record.north),
    south: record.south == null ? null : Number(record.south),
    east: record.east == null ? null : Number(record.east),
    west: record.west == null ? null : Number(record.west),
    color: record.color == null ? null : String(record.color),
    opacity: record.opacity == null ? null : Number(record.opacity),
    controlPoints: record.controlPoints == null ? null : String(record.controlPoints),
    shape: record.shape == null ? null : String(record.shape),
    visible: record.visible !== false,
    sequence: record.sequence == null ? 0 : Number(record.sequence),
  }
}

export async function listMapAttachments(mapKey: string): Promise<MapAttachment[]> {
  const key = mapKey.trim()
  if (!key) return []

  const domain = JSON.stringify([['mapKey', '=', key]])
  const page = await listModelRecordsPage(
    MAP_ATTACHMENT_APP,
    MAP_ATTACHMENT_MODEL,
    ATTACHMENT_SELECTION_FIELDS,
    { page: 1, pageSize: 100_000, domain, includeCount: false },
    'mapsAttachments',
  )

  return page.items
    .map(normalizeAttachment)
    .sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0) || a.name.localeCompare(b.name))
}

export async function createMapAttachment(input: MapAttachmentInput): Promise<MapAttachment> {
  const views = await fetchModelViews(MAP_ATTACHMENT_APP)
  const view =
    views.find((item) => item.kind === 'list' && item.model === MAP_ATTACHMENT_MODEL) ??
    views.find((item) => item.kind === 'form' && item.model === MAP_ATTACHMENT_MODEL)

  if (!view?.fields?.length) {
    throw new Error('Map attachment metadata is unavailable')
  }

  const uploadFile = input.kind === 'image' ? input.file : undefined
  const values: Record<string, unknown> = {
    mapKey: input.mapKey,
    name: input.name,
    kind: input.kind,
    format: input.format,
    sourceName: input.sourceName,
    data: uploadFile ? 'pending' : input.data,
    pointCount: input.pointCount,
    color: input.color ?? DEFAULT_IMPORT_COLOR,
    shape: input.shape ?? 'circle',
    visible: input.visible ?? true,
    sequence: input.sequence ?? 10,
  }

  if (input.north != null) values.north = input.north
  if (input.south != null) values.south = input.south
  if (input.east != null) values.east = input.east
  if (input.west != null) values.west = input.west
  if (input.opacity != null) values.opacity = input.opacity
  if (input.controlPoints) values.controlPoints = JSON.stringify(input.controlPoints)

  const record = await createModelRecord(
    MAP_ATTACHMENT_APP,
    MAP_ATTACHMENT_MODEL,
    view.fields,
    values,
    'mapsCreateAttachment',
  )
  if (!uploadFile) return normalizeAttachment(record)

  let uploadedId = ''
  try {
    const uploaded = await uploadStorageFile(uploadFile, {
      app: 'maps',
      visibility: 'private',
      ownerApp: 'maps',
      ownerModel: MAP_ATTACHMENT_MODEL,
      ownerRecordId: String(record.id),
      metadata: { mapKey: input.mapKey, kind: input.kind },
    })
    uploadedId = uploaded.id
    const updated = await updateModelRecord(
      MAP_ATTACHMENT_APP,
      MAP_ATTACHMENT_MODEL,
      String(record.id),
      view.fields,
      { data: uploaded.url },
      'mapsUpdateAttachment',
    )
    return normalizeAttachment(updated)
  } catch (error) {
    if (uploadedId) await deleteStorageFile(uploadedId).catch(() => undefined)
    await deleteModelRecord(
      MAP_ATTACHMENT_APP,
      MAP_ATTACHMENT_MODEL,
      String(record.id),
      'mapsDeleteAttachment',
    ).catch(() => undefined)
    throw error
  }
}

export async function updateMapAttachment(
  id: string,
  patch: MapAttachmentUpdateInput,
): Promise<MapAttachment> {
  const views = await fetchModelViews(MAP_ATTACHMENT_APP)
  const view =
    views.find((item) => item.kind === 'list' && item.model === MAP_ATTACHMENT_MODEL) ??
    views.find((item) => item.kind === 'form' && item.model === MAP_ATTACHMENT_MODEL)

  if (!view?.fields?.length) {
    throw new Error('Map attachment metadata is unavailable')
  }

  const values: Record<string, unknown> = {}

  if (patch.name != null) values.name = patch.name.trim()
  if (patch.color != null) values.color = patch.color
  if (patch.shape != null) values.shape = patch.shape
  if (patch.opacity != null) values.opacity = patch.opacity
  if (patch.north != null) values.north = patch.north
  if (patch.south != null) values.south = patch.south
  if (patch.east != null) values.east = patch.east
  if (patch.west != null) values.west = patch.west
  if (patch.controlPoints != null) values.controlPoints = JSON.stringify(patch.controlPoints)

  const record = await updateModelRecord(
    MAP_ATTACHMENT_APP,
    MAP_ATTACHMENT_MODEL,
    id,
    view.fields,
    values,
    'mapsUpdateAttachment',
  )
  return normalizeAttachment(record)
}

export function parseAttachmentControlPoints(raw?: string | null): MapControlPoint[] {
  if (!raw?.trim()) return []

  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []

    const points: MapControlPoint[] = []

    for (const item of parsed) {
      if (!isRecord(item)) continue
      const x = Number(item.x)
      const y = Number(item.y)
      const latitude = Number(item.latitude)
      const longitude = Number(item.longitude)

      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        continue
      }

      points.push({ x, y, latitude, longitude })
    }

    return points
  } catch {
    return []
  }
}

export async function deleteMapAttachment(id: string): Promise<void> {
  await deleteModelRecord(MAP_ATTACHMENT_APP, MAP_ATTACHMENT_MODEL, id, 'mapsDeleteAttachment')
}

export function parseAttachmentPoints(data?: string | null): ImportedMapPoint[] {
  if (!data?.trim()) return []

  try {
    const parsed = JSON.parse(data) as unknown
    if (!Array.isArray(parsed)) return []

    const points: ImportedMapPoint[] = []

    for (const item of parsed) {
      if (!isRecord(item)) continue
      const latitude = parseCoordinate(item.latitude ?? item.lat)
      const longitude = parseCoordinate(item.longitude ?? item.lng ?? item.lon)
      if (latitude == null || longitude == null || !validLatLon(latitude, longitude)) continue

      points.push({
        latitude,
        longitude,
        label: item.label == null ? undefined : String(item.label),
        title: item.title == null ? undefined : String(item.title),
        popup: item.popup == null ? undefined : String(item.popup),
      })
    }

    return points
  } catch {
    return []
  }
}

export type MapAttachmentBounds = {
  north: number
  south: number
  east: number
  west: number
}

export function attachmentBounds(attachment: MapAttachment): MapAttachmentBounds | null {
  const north = Number(attachment.north)
  const south = Number(attachment.south)
  const east = Number(attachment.east)
  const west = Number(attachment.west)

  if (
    !Number.isFinite(north) ||
    !Number.isFinite(south) ||
    !Number.isFinite(east) ||
    !Number.isFinite(west) ||
    north <= south ||
    east <= west
  ) {
    return null
  }

  return { north, south, east, west }
}
