import type { CSSProperties } from 'react'

export function parseFormSpan(raw: string | number | null | undefined): {
  gridSpan?: number
  width?: string
  flexGrow?: number
} {
  if (raw == null || raw === '') return {}
  if (typeof raw === 'number') {
    return raw > 0 ? { gridSpan: raw } : {}
  }
  const s = String(raw).trim()
  if (!s) return {}
  if (/^\d+$/.test(s)) {
    const n = Number(s)
    return n > 0 ? { gridSpan: n } : {}
  }
  if (s.includes('/')) {
    const [num, den] = s.split('/').map((part) => Number(part.trim()))
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return {}
    return { flexGrow: num / den, width: `${(num / den) * 100}%` }
  }
  if (s.endsWith('%')) return { width: s }
  return {}
}

export function formItemStyle(
  span: string | number | null | undefined,
  mode: 'grid' | 'col' | 'row',
): CSSProperties {
  const parsed = parseFormSpan(span)
  if (mode === 'grid' && parsed.gridSpan) {
    return { gridColumn: `span ${parsed.gridSpan}` }
  }
  if (mode === 'row') {
    if (parsed.flexGrow != null) {
      return { flex: `${parsed.flexGrow} 1 0`, minWidth: 0 }
    }
    if (parsed.width) return { width: parsed.width, flex: '0 0 auto', minWidth: 0 }
  }
  if (mode === 'col') {
    if (parsed.width) return { width: parsed.width, maxWidth: '100%', alignSelf: 'flex-start' }
    if (parsed.flexGrow != null) {
      return { width: `${parsed.flexGrow * 100}%`, maxWidth: '100%' }
    }
  }
  return parsed.width ? { width: parsed.width, maxWidth: '100%' } : {}
}