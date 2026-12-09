/** Client-side domain checks for spec view actions (flat triples and `in`). */

type Clause = [string, string, unknown]

function parseClauses(domain: string | null | undefined): Clause[] {
  const raw = domain?.trim() ?? ''
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: Clause[] = []
    for (const item of parsed) {
      if (!Array.isArray(item) || item.length < 3) continue
      out.push([String(item[0]), String(item[1]), item[2]])
    }
    return out
  } catch {
    return []
  }
}

function recordValue(record: Record<string, unknown>, field: string): unknown {
  if (field in record) return record[field]
  const camel = field.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
  if (camel in record) return record[camel]
  return record[field]
}

function asString(val: unknown): string {
  if (val == null) return ''
  return String(val)
}

function matchClause(record: Record<string, unknown>, field: string, op: string, want: unknown): boolean {
  const got = recordValue(record, field)
  const opNorm = op.trim().toLowerCase()
  switch (opNorm) {
    case '=':
    case '==':
      return asString(got) === asString(want)
    case '!=':
    case '<>':
      if (want === '' || want == null) return asString(got).trim() !== ''
      return asString(got) !== asString(want)
    case 'in': {
      const list = Array.isArray(want) ? want : [want]
      return list.some((item) => asString(item) === asString(got))
    }
    case 'not in':
    case 'not_in': {
      const list = Array.isArray(want) ? want : [want]
      return !list.some((item) => asString(item) === asString(got))
    }
    default:
      return true
  }
}

export function recordMatchesDomain(
  record: Record<string, unknown>,
  domain: string | null | undefined,
): boolean {
  const clauses = parseClauses(domain)
  if (!clauses.length) return true
  return clauses.every(([field, op, value]) => matchClause(record, field, op, value))
}

/** Field names referenced in action `domain` clauses — fetch these even when not on the form/list. */
export function domainFieldsFromActions(
  actions: { domain?: string | null }[] | null | undefined,
): string[] {
  const out = new Set<string>()
  for (const action of actions ?? []) {
    for (const [field] of parseClauses(action.domain)) {
      const key = field.trim()
      if (key) out.add(key)
    }
  }
  return [...out]
}