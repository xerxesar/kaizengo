export type AudienceKind = 'role' | 'user' | 'path'

export function parseAudience(raw: string): { kind: AudienceKind; value: string } {
  const s = raw.trim()
  if (s.startsWith('role:')) return { kind: 'role', value: s.slice(5) }
  if (s.startsWith('user:')) return { kind: 'user', value: s.slice(5) }
  return { kind: 'path', value: s }
}

export function formatAudience(kind: AudienceKind, value: string): string {
  const v = value.trim()
  if (!v) return ''
  switch (kind) {
    case 'role':
      return `role:${v}`
    case 'user':
      return `user:${v}`
    default:
      return v
  }
}