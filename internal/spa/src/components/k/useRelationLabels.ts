import { useCallback, useEffect, useMemo, useState } from 'react'
import { titleCase } from '@/lib/labels'
import type { Column } from '@/lib/types'
import {
  fieldRelation,
  loadRelationLabels,
  resolveRelationTarget,
  type RelationTarget,
} from './relation'

const labelCache = new Map<string, string>()
const inflightBatches = new Map<string, Promise<Record<string, string>>>()
const RELATION_TYPES = new Set(['many2one', 'many2many', 'one2many', 'fk', 'relation'])

function relationIds(value: unknown): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.map((item) => String(item ?? '').trim()).filter(Boolean))]
  }
  if (value == null || value === '') return []
  if (typeof value === 'object') {
    const id = (value as { id?: unknown }).id
    return id == null ? [] : relationIds(id)
  }
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function isRelationColumn(column: Column<Record<string, unknown>>): boolean {
  if (RELATION_TYPES.has((column.type ?? '').toLowerCase())) return true
  if (column.widget === 'relation') return true
  return Boolean(fieldRelation(column.key, column.relation))
}

function relationOf(column: Column<Record<string, unknown>>): string | undefined {
  return fieldRelation(column.key, column.relation)
}

type RelationBucket = { target: RelationTarget; ids: Set<string> }

/** Resolve many2one/many2many labels in batches for table/kanban cells and exports. */
export function useRelationLabels(options: {
  app: string
  items: Record<string, unknown>[]
  columns: Column<Record<string, unknown>>[]
  enabled?: boolean
}): {
  formatValue: (column: Column<Record<string, unknown>>, value: unknown) => string | null
} {
  const { app, items, columns, enabled = true } = options

  const buckets = useMemo(() => {
    const map = new Map<string, RelationBucket>()
    if (!enabled) return map
    for (const column of columns) {
      if (!isRelationColumn(column)) continue
      const relation = relationOf(column)
      if (!relation) continue
      const target = resolveRelationTarget(app, relation)
      if (!target) continue
      let bucket = map.get(target.modelRef)
      if (!bucket) {
        bucket = { target, ids: new Set() }
        map.set(target.modelRef, bucket)
      }
      for (const item of items) {
        for (const id of relationIds(item[column.key])) bucket.ids.add(id)
      }
    }
    return map
  }, [app, columns, items, enabled])

  const signature = useMemo(
    () =>
      [...buckets.entries()]
        .map(([modelRef, bucket]) => `${modelRef}:${[...bucket.ids].sort().join(',')}`)
        .join('|'),
    [buckets],
  )

  const [, setCacheVersion] = useState(0)

  useEffect(() => {
    if (!signature) return
    let cancelled = false
    const pending: Promise<void>[] = []

    for (const [modelRef, bucket] of buckets) {
      const missing = [...bucket.ids].filter((id) => !labelCache.has(`${modelRef}:${id}`))
      if (!missing.length) continue
      const sorted = missing.sort()
      const batchKey = `${modelRef}|${sorted.join(',')}`
      let request = inflightBatches.get(batchKey)
      if (!request) {
        request = loadRelationLabels(bucket.target, sorted).finally(() => {
          inflightBatches.delete(batchKey)
        })
        inflightBatches.set(batchKey, request)
      }
      pending.push(
        request
          .then((labels) => {
            for (const [id, label] of Object.entries(labels)) {
              labelCache.set(`${modelRef}:${id}`, label)
            }
          })
          .catch(() => {
            /* keep raw ids when labels cannot be resolved */
          }),
      )
    }

    if (!pending.length) return
    void Promise.all(pending).then(() => {
      if (!cancelled) setCacheVersion((version) => version + 1)
    })
    return () => {
      cancelled = true
    }
  }, [signature, buckets])

  const formatValue = useCallback(
    (column: Column<Record<string, unknown>>, value: unknown): string | null => {
      if (!isRelationColumn(column)) return null
      const relation = relationOf(column)
      const target = resolveRelationTarget(app, relation)
      if (!target) return null
      const ids = relationIds(value)
      if (!ids.length) return ''
      return ids
        .map((id) => labelCache.get(`${target.modelRef}:${id}`) ?? id)
        .join(', ')
    },
    [app],
  )

  return { formatValue }
}

export type FieldMeta = {
  key: string
  label?: string
  type?: string
  relation?: string | null
}

/**
 * Relation labels plus a group/axis value formatter for query-backed views.
 * Loads labels for visible columns and every relation field in `fields`, so
 * grouping, charts, and pivots resolve model labels instead of raw ids.
 */
export function useFieldValueLabel(options: {
  app: string
  items: Record<string, unknown>[]
  columns?: Column<Record<string, unknown>>[]
  fields?: FieldMeta[]
  tr: (key: string, fallback: string) => string
  enabled?: boolean
}): {
  formatValue: (column: Column<Record<string, unknown>>, value: unknown) => string | null
  fieldValueLabel: (field: string, value: string) => string
} {
  const { app, items, columns = [], fields = [], tr, enabled = true } = options
  const labelColumns = useMemo(() => {
    const out: Column<Record<string, unknown>>[] = [...columns]
    const seen = new Set(out.map((column) => column.key))
    for (const field of fields) {
      const relation = fieldRelation(field.key, field.relation)
      if (!relation || seen.has(field.key)) continue
      out.push({
        key: field.key,
        label: field.label ?? field.key,
        type: field.type,
        relation,
      })
      seen.add(field.key)
    }
    return out
  }, [columns, fields])
  const { formatValue } = useRelationLabels({ app, items, columns: labelColumns, enabled })

  const fieldValueLabel = useCallback(
    (field: string, value: string): string => {
      if (!value) return tr('k.table.empty_value', '(empty)')
      const meta = fields.find((item) => item.key === field)
      const type = (meta?.type ?? '').toLowerCase()
      if (type === 'bool' || type === 'boolean') {
        return value === 'true' || value === '1'
          ? tr('k.table.yes', 'Yes')
          : tr('k.table.no', 'No')
      }
      if (type === 'enum') return titleCase(value)
      const relation = fieldRelation(field, meta?.relation)
      if (relation) {
        const formatted = formatValue(
          { key: field, label: meta?.label ?? field, type, relation },
          value,
        )
        if (formatted) return formatted
      }
      return value
    },
    [fields, formatValue, tr],
  )

  return { formatValue, fieldValueLabel }
}
