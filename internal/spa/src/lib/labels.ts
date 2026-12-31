import { formatCalendarValue } from './calendar-runtime'
/** Display labels for spec field keys (`topicId` → Topic, `updatedAt` → Updated At). */
export function humanizeLabel(raw: string | null | undefined): string {
  let s = String(raw ?? '').trim()
  if (!s) return s
  s = s.replace(/[_-]+/g, ' ')
  s = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  s = s.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  s = s.replace(/\s+ids$/i, 's')
  s = s.replace(/\s+id$/i, '')
  s = s.replace(/\s+/g, ' ').trim()
  return s
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

/** True when a string looks like an untranslated catalog key (`app.field.name`). */
export function looksLikeMessageKey(s: string): boolean {
  return /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(s.trim())
}

/** First catalog hit that is not the key itself. */
export function translateOr(
  t: (key: string) => string,
  keys: string[],
  fallback: string,
): string {
  for (const key of keys) {
    if (!key) continue
    const value = t(key)
    if (value && value !== key && !looksLikeMessageKey(value)) return value
  }
  return fallback
}

export function titleCase(value: string): string {
  const s = value.trim()
  if (!s) return s
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s
  return humanizeLabel(s)
}

const TIME_KEYS = new Set(['updatedAt', 'createdAt', 'deletedAt'])

/**
 * Fields that identify a model record for display, in priority order:
 * display name / title / label, then code, then name. Callers fall back to
 * the record id when none of these have a value.
 */
export const RECORD_LABEL_FIELDS = ['displayName', 'title', 'label', 'code', 'name'] as const

const PLACEHOLDER_LABELS = new Set(['<nil>', 'null'])

export function cleanRecordLabel(raw: unknown): string {
  if (raw == null) return ''
  const text = String(raw).trim()
  return !text || PLACEHOLDER_LABELS.has(text) ? '' : text
}

/**
 * Human label for a model record. Explicit `preferred` field(s) win, then
 * the standard display-name → code → name order, then the record id.
 */
export function recordLabel(
  record: Record<string, unknown> | null | undefined,
  preferred?: string | string[] | null,
): string {
  if (!record) return ''
  const fields: string[] = []
  const add = (raw?: string | null) => {
    const key = raw?.trim()
    if (key && !fields.includes(key)) fields.push(key)
  }
  if (Array.isArray(preferred)) preferred.forEach(add)
  else add(preferred ?? undefined)
  for (const field of RECORD_LABEL_FIELDS) add(field)
  for (const field of fields) {
    const value = cleanRecordLabel(record[field])
    if (value) return value
  }
  return cleanRecordLabel(record.id)
}

/**
 * Candidate fields to request for automatic labels, filtered to `available`
 * model fields when metadata is known. Explicit `preferred` fields come first.
 */
export function recordLabelFields(
  preferred?: string | string[] | null,
  available?: Set<string> | null,
): string[] {
  const out: string[] = []
  const add = (raw?: string | null) => {
    const key = raw?.trim()
    if (!key || out.includes(key)) return
    if (available && !available.has(key)) return
    out.push(key)
  }
  if (Array.isArray(preferred)) preferred.forEach(add)
  else add(preferred ?? undefined)
  for (const field of RECORD_LABEL_FIELDS) add(field)
  return out
}

export function formatFieldValue(key: string, value: unknown, type?: string): string {
  if (value == null || value === '') return ''
  const kind = (type ?? '').toLowerCase()
  if (TIME_KEYS.has(key) || kind === 'datetime' || kind === 'timestamp') {
    const formatted = formatCalendarValue(String(value), {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    })
    if (formatted !== String(value)) return formatted
  }
  if (kind === 'date') {
    const formatted = formatCalendarValue(String(value), { year: 'numeric', month: 'short', day: 'numeric' })
    if (formatted !== String(value)) return formatted
  }
  if (kind === 'bool' || kind === 'boolean') {
    return value ? 'Yes' : 'No'
  }
  if (kind === 'enum') return titleCase(String(value))
  if (Array.isArray(value)) return value.map((item) => titleCase(String(item))).join(', ')
  return String(value)
}

export function enumBadgeVariant(
  value: string,
): 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted' {
  switch (value.trim().toLowerCase()) {
    case 'happy':
    case 'success':
    case 'active':
    case 'done':
    case 'approved':
    case 'open':
      return 'success'
    case 'warning':
    case 'pending':
    case 'neutral':
    case 'approval':
    case 'purchasing':
      return 'warning'
    case 'critical':
      return 'danger'
    case 'normal':
      return 'muted'
    case 'danger':
    case 'error':
    case 'blocked':
    case 'failed':
    case 'rejected':
      return 'danger'
    case 'draft':
      return 'muted'
    case 'formal':
    case 'info':
      return 'info'
    default:
      return 'default'
  }
}
