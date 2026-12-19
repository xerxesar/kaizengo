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

export function formatFieldValue(key: string, value: unknown, type?: string): string {
  if (value == null || value === '') return ''
  const kind = (type ?? '').toLowerCase()
  if (TIME_KEYS.has(key) || kind === 'datetime' || kind === 'timestamp') {
    const date = new Date(String(value))
    if (!Number.isNaN(date.getTime())) return date.toLocaleString()
  }
  if (kind === 'date') {
    const date = new Date(String(value))
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString()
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
