import { formatFieldValue, humanizeLabel, recordLabel } from '@/lib/labels'
import type { ModelMapLayer } from '@/lib/model-client'
import type { KMapPoint } from './KMap'

export type MapFieldMeta = {
  key: string
  label?: string | null
  type?: string | null
}

const MIN_LATITUDE = -90
const MAX_LATITUDE = 90
const MIN_LONGITUDE = -180
const MAX_LONGITUDE = 180

function parseCoordinate(raw: unknown): number | null {
  if (raw == null || raw === '') return null

  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function textValue(raw: unknown): string {
  return raw == null ? '' : String(raw).trim()
}

function mapFieldLabel(field: MapFieldMeta | undefined, key: string): string {
  return humanizeLabel(field?.label || key)
}

/** Convert model records into map points using layer coordinate/display fields. */
export function buildMapPoints(
  layer: ModelMapLayer,
  records: Record<string, unknown>[],
  fields: MapFieldMeta[],
): KMapPoint[] {
  const fieldsByKey = new Map(fields.map((field) => [field.key, field]))
  const points: KMapPoint[] = []

  for (const record of records) {
    const latitude = parseCoordinate(record[layer.latField])
    const longitude = parseCoordinate(record[layer.lonField])

    if (
      latitude == null ||
      longitude == null ||
      latitude < MIN_LATITUDE ||
      latitude > MAX_LATITUDE ||
      longitude < MIN_LONGITUDE ||
      longitude > MAX_LONGITUDE
    ) {
      continue
    }

    const id = textValue(record.id) || `${latitude},${longitude}`
    const label =
      textValue(record[layer.labelField ?? '']) ||
      textValue(record[layer.titleField ?? '']) ||
      recordLabel(record) ||
      id
    const title = textValue(record[layer.titleField ?? '']) || label
    const popupLines = (layer.popupFields ?? []).flatMap((key) => {
      const field = fieldsByKey.get(key)
      const value = formatFieldValue(key, record[key], field?.type ?? undefined)

      if (!value) return []

      return [`${mapFieldLabel(field, key)}: ${value}`]
    })

    points.push({
      id,
      latitude,
      longitude,
      label,
      title,
      popup: popupLines.join('\n'),
      data: record,
    })
  }

  return points
}

/** Layers usable by a collection's map view: matching model first, else fall back to the first layer. */
export function mapLayersForModel(layers: ModelMapLayer[] | null | undefined, model: string): ModelMapLayer[] {
  const list = layers ?? []
  const matching = list.filter((layer) => layer.model === model)

  if (matching.length > 0) return matching
  return list.length > 0 ? [list[0]] : []
}

export function resolveMapCenter(center: number[] | null | undefined): [number, number] | undefined {
  if (!center || center.length !== 2) return undefined
  return [center[0], center[1]]
}
