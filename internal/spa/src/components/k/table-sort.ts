export type SortDirection = 'asc' | 'desc'

export type SortTerm = {
  field: string
  direction: SortDirection
  desc: boolean
}

const SEP = ':'

export function parseOrderBy(orderBy?: string[] | null): SortTerm[] {
  const out: SortTerm[] = []
  const seen = new Set<string>()
  for (const raw of orderBy ?? []) {
    const token = raw.trim()
    if (!token) continue
    const idx = token.indexOf(SEP)
    const field = (idx >= 0 ? token.slice(0, idx) : token).trim()
    const dir = idx >= 0 ? token.slice(idx + 1).trim().toLowerCase() : 'asc'
    if (!field || seen.has(field)) continue
    seen.add(field)
    const direction: SortDirection = dir === 'desc' ? 'desc' : 'asc'
    out.push({ field, direction, desc: direction === 'desc' })
  }
  return out
}

export function formatOrderBy(terms: SortTerm[]): string[] {
  return terms.map((term) => `${term.field}:${term.direction}`)
}

/** Cycle a column's sort state; Shift+Click adds/toggles secondary sorts. */
export function toggleOrderBy(
  orderBy: string[],
  field: string,
  additive: boolean,
): string[] {
  const terms = parseOrderBy(orderBy)
  const existing = terms.find((term) => term.field === field)

  if (!additive) {
    if (!existing) return [`${field}:asc`]
    if (existing.direction === 'asc') return [`${field}:desc`]
    return []
  }

  if (!existing) return formatOrderBy([...terms, { field, direction: 'asc', desc: false }])
  if (existing.direction === 'asc') {
    return formatOrderBy(
      terms.map((term) => (term.field === field ? { ...term, direction: 'desc', desc: true } : term)),
    )
  }
  return formatOrderBy(terms.filter((term) => term.field !== field))
}

export function sortTermFor(
  orderBy: string[],
  field: string,
): { direction: SortDirection; index: number } | null {
  const terms = parseOrderBy(orderBy)
  const index = terms.findIndex((term) => term.field === field)
  if (index < 0) return null
  return { direction: terms[index].direction, index: terms.length > 1 ? index : -1 }
}

function isEmptyValue(value: unknown): boolean {
  return value == null || value === ''
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** Client-side comparator for items-mode collections (`orderBy` tokens). */
export function sortRows<T extends Record<string, unknown>>(
  rows: T[],
  orderBy: string[],
): T[] {
  const terms = parseOrderBy(orderBy)
  if (!terms.length) return rows
  return [...rows].sort((a, b) => {
    for (const term of terms) {
      const left = a[term.field]
      const right = b[term.field]
      const leftEmpty = isEmptyValue(left)
      const rightEmpty = isEmptyValue(right)
      if (leftEmpty && rightEmpty) continue
      if (leftEmpty) return 1
      if (rightEmpty) return -1
      const cmp = compareValues(left, right)
      if (cmp !== 0) return term.desc ? -cmp : cmp
    }
    return 0
  })
}
