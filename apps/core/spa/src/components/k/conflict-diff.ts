/** Line diff and path grouping for domain conflict resolution. No diff dependency. */

export const CONFLICT_GROUP_ORDER = ['workflows', 'models', 'fields', 'menus', 'security', 'other'] as const

export type ConflictGroupId = (typeof CONFLICT_GROUP_ORDER)[number]

export type DiffKind = 'same' | 'change'

export type DiffLine = {
  text: string
  kind: DiffKind
}

const DIFF_LINE_CAP = 400

export function conflictGroup(path: string): ConflictGroupId {
  if (path === 'workflows' || path.startsWith('workflows.')) return 'workflows'
  if (path.includes('.fields.') || path.startsWith('fields.')) return 'fields'
  if (path === 'models' || path.startsWith('models.')) return 'models'
  if (
    path === 'menus' ||
    path.startsWith('menus.') ||
    path === 'nav' ||
    path.startsWith('nav.') ||
    path.startsWith('exports.menus')
  ) {
    return 'menus'
  }
  if (path === 'security' || path.startsWith('security.')) return 'security'
  return 'other'
}

/** Segments shown under a group. `models.lead.fields.amount` → lead / amount. */
export function conflictSegments(path: string, group: ConflictGroupId): string[] {
  let rest = path
  switch (group) {
    case 'workflows':
      rest = path.replace(/^workflows\.?/, '')
      break
    case 'fields': {
      const match = /^models\.([^.]+)\.fields\.(.+)$/.exec(path)
      if (match) return [match[1], ...match[2].split('.').filter(Boolean)]
      rest = path.replace(/^fields\.?/, '')
      break
    }
    case 'models':
      rest = path.replace(/^models\.?/, '')
      break
    case 'menus':
      rest = path.replace(/^(?:exports\.menus|menus|nav)\.?/, '')
      break
    case 'security':
      rest = path.replace(/^security\.?/, '')
      break
    default:
      rest = path
  }
  const parts = rest.split('.').filter(Boolean)
  return parts.length ? parts : [path]
}

export type ConflictTreeNode = {
  key: string
  label: string
  path?: string
  children: ConflictTreeNode[]
}

export function buildConflictTree(paths: string[], group: ConflictGroupId): ConflictTreeNode[] {
  const roots: ConflictTreeNode[] = []
  for (const path of paths) {
    const segments = conflictSegments(path, group)
    let level = roots
    for (let i = 0; i < segments.length; i++) {
      const key = segments.slice(0, i + 1).join('.')
      let node = level.find((item) => item.key === key)
      if (!node) {
        node = { key, label: segments[i], children: [] }
        level.push(node)
      }
      if (i === segments.length - 1) node.path = path
      level = node.children
    }
  }
  return roots
}

export function isCompactText(value: string | null | undefined): boolean {
  const text = (value ?? '').trim()
  if (!text || text === '(removed)' || text === '—' || text === '-') return true
  return !text.includes('\n')
}

export function isCompactConflict(conflict: {
  ancestor?: string | null
  ours: string
  theirs: string
}): boolean {
  return isCompactText(conflict.ancestor) && isCompactText(conflict.ours) && isCompactText(conflict.theirs)
}

export function plainLines(value: string | null | undefined): DiffLine[] {
  const text = value ?? ''
  if (!text.trim()) return []
  return text.replace(/\r\n/g, '\n').split('\n').map((line) => ({ text: line, kind: 'same' as const }))
}

/** Lines of one side, with lines that differ from the other side marked `change`. */
export function diffLines(ours: string, theirs: string, side: 'ours' | 'theirs'): DiffLine[] {
  const rows = alignLineDiff(ours, theirs)
  const lines: DiffLine[] = []
  for (const row of rows) {
    const text = side === 'ours' ? row.left : row.right
    if (text == null) continue
    lines.push({ text, kind: row.kind === 'same' ? 'same' : 'change' })
  }
  return lines
}

export function conflictSummary(ours: string, theirs: string): string {
  const rows = alignLineDiff(ours, theirs)
  const hit = rows.find((row) => row.kind !== 'same')
  if (!hit) return clip(ours) || clip(theirs)
  const left = clip(hit.left ?? '')
  const right = clip(hit.right ?? '')
  if (left && right) return `${left} → ${right}`
  if (left) return `${left} → (removed)`
  if (right) return `(removed) → ${right}`
  return '(removed)'
}

type AlignedKind = 'same' | 'del' | 'add' | 'change'

type AlignedRow = {
  left: string | null
  right: string | null
  kind: AlignedKind
}

function alignLineDiff(leftText: string, rightText: string): AlignedRow[] {
  const left = splitLines(leftText)
  const right = splitLines(rightText)
  const raw =
    left.length > DIFF_LINE_CAP || right.length > DIFF_LINE_CAP ? indexDiff(left, right) : lcsDiff(left, right)
  return pairRuns(raw)
}

function splitLines(text: string): string[] {
  if (!text) return []
  return text.replace(/\r\n/g, '\n').split('\n')
}

function lcsDiff(a: string[], b: string[]): AlignedRow[] {
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0))
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i]
    const next = dp[i + 1]
    for (let j = m - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? next[j + 1] + 1 : Math.max(next[j], row[j + 1])
    }
  }
  const raw: AlignedRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ left: a[i], right: b[j], kind: 'same' })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ left: a[i], right: null, kind: 'del' })
      i++
    } else {
      raw.push({ left: null, right: b[j], kind: 'add' })
      j++
    }
  }
  while (i < n) {
    raw.push({ left: a[i], right: null, kind: 'del' })
    i++
  }
  while (j < m) {
    raw.push({ left: null, right: b[j], kind: 'add' })
    j++
  }
  return raw
}

function indexDiff(a: string[], b: string[]): AlignedRow[] {
  const n = Math.max(a.length, b.length)
  const raw: AlignedRow[] = []
  for (let i = 0; i < n; i++) {
    const left = i < a.length ? a[i] : null
    const right = i < b.length ? b[i] : null
    if (left === right) raw.push({ left, right, kind: 'same' })
    else if (left == null) raw.push({ left: null, right, kind: 'add' })
    else if (right == null) raw.push({ left, right: null, kind: 'del' })
    else raw.push({ left, right, kind: 'change' })
  }
  return raw
}

function pairRuns(raw: AlignedRow[]): AlignedRow[] {
  const out: AlignedRow[] = []
  let i = 0
  while (i < raw.length) {
    if (raw[i].kind === 'same' || raw[i].kind === 'change') {
      out.push(raw[i])
      i++
      continue
    }
    const dels: AlignedRow[] = []
    const adds: AlignedRow[] = []
    while (i < raw.length && (raw[i].kind === 'del' || raw[i].kind === 'add')) {
      if (raw[i].kind === 'del') dels.push(raw[i])
      else adds.push(raw[i])
      i++
    }
    const n = Math.max(dels.length, adds.length)
    for (let k = 0; k < n; k++) {
      const left = dels[k]?.left ?? null
      const right = adds[k]?.right ?? null
      let kind: AlignedKind = 'change'
      if (left == null) kind = 'add'
      else if (right == null) kind = 'del'
      else if (left === right) kind = 'same'
      out.push({ left, right, kind })
    }
  }
  return out
}

function clip(text: string, max = 48): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!flat) return ''
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
