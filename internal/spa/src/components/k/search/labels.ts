import { titleCase } from '@/lib/labels'

export type Translate = (key: string, fallback: string) => string

const OP_LABEL_KEYS: Record<string, { key: string; fallback: string }> = {
  '=': { key: 'k.filter.op.eq', fallback: 'equals' },
  '!=': { key: 'k.filter.op.neq', fallback: 'not equal' },
  '>': { key: 'k.filter.op.gt', fallback: 'greater than' },
  '<': { key: 'k.filter.op.lt', fallback: 'less than' },
  '>=': { key: 'k.filter.op.gte', fallback: 'at least' },
  '<=': { key: 'k.filter.op.lte', fallback: 'at most' },
  ilike: { key: 'k.filter.op.contains', fallback: 'contains' },
  like: { key: 'k.filter.op.contains', fallback: 'contains' },
  in: { key: 'k.filter.op.in', fallback: 'is any of' },
  'not in': { key: 'k.filter.op.not_in', fallback: 'is none of' },
  'is set': { key: 'k.filter.op.is_set', fallback: 'is set' },
  'is not set': { key: 'k.filter.op.is_not_set', fallback: 'is not set' },
}

export function domainOpLabel(op: string, tr: Translate): string {
  const entry = OP_LABEL_KEYS[op.toLowerCase()]
  return entry ? tr(entry.key, entry.fallback) : op
}

export function domainValueLabel(
  op: string,
  value: unknown,
  type: string | undefined,
  tr: Translate,
): string {
  if (value == null) return ''
  const kind = (type ?? '').toLowerCase()
  const lowerOp = op.toLowerCase()
  const formatOne = (item: unknown): string => {
    if (typeof item === 'boolean') {
      return item ? tr('k.table.yes', 'Yes') : tr('k.table.no', 'No')
    }
    let text = String(item)
    if ((lowerOp === 'ilike' || lowerOp === 'like') && text.includes('%')) {
      text = text.replace(/^%+|%+$/g, '')
    }
    if (kind === 'enum') return titleCase(text)
    if (kind === 'bool' || kind === 'boolean') {
      const lower = text.toLowerCase()
      if (lower === 'true' || lower === '1') return tr('k.table.yes', 'Yes')
      if (lower === 'false' || lower === '0') return tr('k.table.no', 'No')
    }
    return text
  }
  if (Array.isArray(value)) return value.map(formatOne).join(', ')
  return formatOne(value)
}
