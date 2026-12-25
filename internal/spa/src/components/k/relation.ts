import {
  fetchModelViews,
  isNamespaced,
  listModelRecordsPage,
  parseNamespace,
  type ModelRecord,
} from '@/lib/model-client'
import { recordLabel, recordLabelFields } from '@/lib/labels'

export { recordLabel }

export type RelationTarget = {
  app: string
  model: string
  /** `app.model` key used for caches and record navigation. */
  modelRef: string
}

/** Injected placement context columns that point at identity records. */
const CONTEXT_RELATIONS: Record<string, string> = {
  companyId: 'identity.company',
  projectId: 'identity.project',
  siteId: 'identity.site',
}

/** Implicit target for injected `companyId` / `projectId` / `siteId` fields. */
export function implicitRelationTarget(field: string): string | undefined {
  return CONTEXT_RELATIONS[field.trim()]
}

/** Declared relation, or the implicit placement relation for context fields. */
export function fieldRelation(field: string, relation?: string | null): string | undefined {
  const explicit = relation?.trim()
  if (explicit) return explicit
  return implicitRelationTarget(field)
}

/** Resolve `relation:` spec (`app.model` or bare `model` relative to `app`). */
export function resolveRelationTarget(
  app: string,
  relation?: string | null,
): RelationTarget | null {
  const raw = relation?.trim()
  if (!raw) return null
  if (isNamespaced(raw)) {
    const { app: relApp, name } = parseNamespace(raw)
    const model = name.trim()
    const targetApp = relApp.trim()
    if (!targetApp || !model) return null
    return { app: targetApp, model, modelRef: `${targetApp}.${model}` }
  }
  const boundApp = (app ?? '').trim()
  if (!boundApp) return null
  return { app: boundApp, model: raw, modelRef: `${boundApp}.${raw}` }
}

/** Normalized, de-duplicated field names for autocomplete search/shadow matching. */
export function normalizeSearchFields(fields?: string[] | null): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of fields ?? []) {
    const field = raw.trim()
    if (!field || seen.has(field)) continue
    seen.add(field)
    out.push(field)
  }
  return out
}

/** Search fields for relation pickers. Defaults to display-label precedence fields. */
export function searchInFields(_model: string, fields: string | string[]): string[] {
  return normalizeSearchFields(Array.isArray(fields) ? fields : [fields])
}

const labelFieldsCache = new Map<string, Promise<string[]>>()

async function resolveLabelFields(app: string, model: string): Promise<string[]> {
  const appName = (app ?? '').trim()
  const modelName = (model ?? '').trim()
  if (!appName || !modelName) return ['name']
  try {
    const views = await fetchModelViews(appName)
    const available = new Set<string>()
    for (const view of views) {
      if (view.model !== modelName) continue
      for (const field of view.fields ?? []) if (field.key) available.add(field.key)
      for (const column of view.columns ?? []) if (column.key) available.add(column.key)
    }
    const fields = recordLabelFields(undefined, available.size ? available : null)
    if (fields.length) return fields
    const fallback = [...available].find((key) => key !== 'id')
    return fallback ? [fallback] : ['name']
  } catch {
    return ['name']
  }
}

/** Cached label columns (display name/code/name/…) for a relation target model. */
export function labelFieldsFor(app: string, model: string): Promise<string[]> {
  const key = `${app.trim()}.${model.trim()}`
  let pending = labelFieldsCache.get(key)
  if (!pending) {
    pending = resolveLabelFields(app, model).catch((error) => {
      labelFieldsCache.delete(key)
      throw error
    })
    labelFieldsCache.set(key, pending)
  }
  return pending
}

/** Cached primary label column for a relation target model. */
export async function labelFieldFor(app: string, model: string): Promise<string> {
  const fields = await labelFieldsFor(app, model)
  return fields[0] ?? 'name'
}

const LABEL_CHUNK_SIZE = 100

/** Batch-load human labels for relation ids grouped by target app.model. */
export async function loadRelationLabels(
  target: RelationTarget,
  ids: string[],
): Promise<Record<string, string>> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
  const labels: Record<string, string> = {}
  if (!unique.length) return labels

  const fields = await labelFieldsFor(target.app, target.model)
  for (let offset = 0; offset < unique.length; offset += LABEL_CHUNK_SIZE) {
    const chunk = unique.slice(offset, offset + LABEL_CHUNK_SIZE)
    const page = await listModelRecordsPage(
      target.app,
      target.model,
      ['id', ...fields],
      {
        page: 1,
        pageSize: chunk.length,
        domain: JSON.stringify([['id', 'in', chunk]]),
        includeCount: false,
      },
    )
    for (const record of page.items as ModelRecord[]) {
      const id = String(record.id ?? '').trim()
      if (id) labels[id] = recordLabel(record)
    }
  }
  return labels
}
