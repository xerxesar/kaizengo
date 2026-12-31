export type CommandArgView = {
  key: string
  label: string
  value: string
}

export type CommandOverview = {
  summary: string
  title: string
  subtitle: string
  args: CommandArgView[]
  raw: string
  showRaw: boolean
}

function tokenizeShell(line: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaped = false

  for (const char of line) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (quote) {
      if (char === quote) {
        quote = null
      } else if (char === '\\' && quote === '"') {
        escaped = true
      } else {
        current += char
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      continue
    }
    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    if (char === '\\') {
      escaped = true
      continue
    }
    current += char
  }

  if (current) tokens.push(current)
  return tokens
}

function splitWords(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

export function humanizeField(key: string): string {
  const words = splitWords(key)
  if (!words.length) return key
  return words
    .map((word, index) => {
      const lower = word.toLowerCase()
      if (lower === 'id') return 'ID'
      if (lower === 'url') return 'URL'
      if (lower === 'gql') return 'GraphQL'
      if (lower === 'ip') return 'IP'
      if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1)
      return lower
    })
    .join(' ')
}

function humanizeAction(value: string): string {
  const words = splitWords(value)
  if (!words.length) return value
  return words
    .map((word, index) => {
      const lower = word.toLowerCase()
      if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1)
      return lower
    })
    .join(' ')
}

function splitOperation(ref: string): { app: string; action: string } | null {
  const dot = ref.indexOf('.')
  if (dot <= 0 || dot >= ref.length - 1) return null
  return { app: ref.slice(0, dot), action: ref.slice(dot + 1) }
}

function parseArgTokens(
  tokens: string[],
  t: (key: string, ...args: Array<string | number>) => string,
  positionalLabels: string[] = [],
): CommandArgView[] {
  const args: CommandArgView[] = []
  let positionalIndex = 0

  for (const token of tokens) {
    if (!token) continue
    if (token.startsWith('--')) {
      const flag = token.slice(2)
      const eq = flag.indexOf('=')
      if (eq > 0) {
        const key = flag.slice(0, eq)
        const value = flag.slice(eq + 1)
        args.push({ key: token, label: humanizeField(key), value: value || '—' })
      } else {
        args.push({ key: token, label: humanizeField(flag), value: 'true' })
      }
      continue
    }
    const eq = token.indexOf('=')
    if (eq > 0) {
      const key = token.slice(0, eq)
      const value = token.slice(eq + 1)
      args.push({ key, label: humanizeField(key), value: value || '—' })
      continue
    }
    const label =
      positionalLabels[positionalIndex] ??
      t('shell.ai.argument_n', positionalIndex + 1)
    positionalIndex += 1
    args.push({ key: `arg:${positionalIndex}`, label, value: token })
  }

  return args
}

const DOMAIN_TITLES: Record<string, string> = {
  apply: 'Apply domain changes',
  'add-field': 'Add domain field',
  'set-field': 'Update domain field',
  'remove-field': 'Remove domain field',
  'add-index': 'Add domain index',
  'set-index': 'Update domain index',
  'remove-index': 'Remove domain index',
  'add-view': 'Add domain view',
  'set-view': 'Update domain view',
  'remove-view': 'Remove domain view',
  'add-menu': 'Add domain menu',
  'set-menu': 'Update domain menu',
  'remove-menu': 'Remove domain menu',
  'add-query': 'Add domain query',
  'set-query': 'Update domain query',
  'remove-query': 'Remove domain query',
  'add-command': 'Add domain command',
  'set-command': 'Update domain command',
  'remove-command': 'Remove domain command',
  revert: 'Revert domain revision',
  delete: 'Delete domain tip',
  import: 'Import domain bundle',
  rebase: 'Rebase domain',
}

const ACTION_TITLES: Record<string, string> = {
  'workflow approve': 'Approve workflow',
  'workflow dismiss': 'Dismiss workflow run',
  'job run': 'Run job now',
  'app install': 'Install app',
  'app upgrade': 'Upgrade app',
}

export type PlatformShellToolArgs = {
  line?: unknown
  commands?: unknown
}

export function platformBatchChanges(line: string): Array<{ field: string; key: string }> {
  const changes = parseBatchCommand(line)
  if (!changes) return []
  const out: Array<{ field: string; key: string }> = []
  for (const change of changes) {
    const field = typeof change.field === 'string' ? change.field.trim() : ''
    if (!field) continue
    out.push({
      field,
      key: typeof change.key === 'string' ? change.key.trim() : '',
    })
  }
  return out
}

export type RecordImpactKind = 'created' | 'modified' | 'deleted' | 'fetched'

const VERB_PREFIXES: Record<RecordImpactKind, string[]> = {
  deleted: ['delete', 'remove', 'drop', 'purge', 'wipe', 'destroy', 'truncate', 'clear'],
  created: ['create', 'add', 'insert', 'new', 'import', 'clone', 'duplicate', 'copy'],
  modified: [
    'update',
    'edit',
    'set',
    'change',
    'rename',
    'move',
    'assign',
    'submit',
    'approve',
    'reject',
    'dismiss',
    'ack',
    'send',
    'publish',
    'archive',
    'restore',
    'apply',
    'revert',
    'upgrade',
    'install',
    'toggle',
    'enable',
    'disable',
  ],
  fetched: ['query', 'get', 'list', 'fetch', 'find', 'search', 'read', 'export', 'count', 'load'],
}

function identityWords(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[._\-/:]+/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
}

/** Best-effort classification of a command/field/action ref by its verb. */
export function classifyRecordAction(text: string): RecordImpactKind | null {
  for (const word of identityWords(text)) {
    for (const kind of ['deleted', 'created', 'modified', 'fetched'] as const) {
      if (VERB_PREFIXES[kind].some((prefix) => word.startsWith(prefix))) {
        return kind
      }
    }
  }
  return null
}

/** Command lines from platform_shell args (new `commands` array or legacy `line`). */
export function platformCommandLines(args: PlatformShellToolArgs): string[] {
  const lines: string[] = []
  if (Array.isArray(args.commands)) {
    for (const item of args.commands) {
      if (typeof item !== 'string') continue
      const line = item.trim()
      if (line) lines.push(line)
    }
  }
  if (!lines.length && typeof args.line === 'string') {
    const line = args.line.trim()
    if (line) lines.push(line)
  }
  return lines
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractBatchPayload(raw: string): string | null {
  const match = raw.match(/^batch(?:\s+|$)/i)
  if (!match) return null
  const rest = raw.slice(match[0].length)
  const lineEnd = rest.indexOf('\n')
  const firstLine = lineEnd >= 0 ? rest.slice(0, lineEnd) : rest
  const heredoc = firstLine.match(/<<\s*['"]?([A-Za-z0-9_]+)['"]?\s*$/)
  if (heredoc) {
    if (lineEnd < 0) return null
    const tag = heredoc[1]
    const lines = rest.slice(lineEnd + 1).split(/\r?\n/)
    const end = lines.findIndex((line) => line.trim() === tag)
    if (end < 0) return null
    return lines.slice(0, end).join('\n').trim()
  }
  const tokens = tokenizeShell(rest)
  if (!tokens.length) return null
  return tokens.join(' ').trim()
}

function parseBatchCommand(raw: string): Record<string, unknown>[] | null {
  const payload = extractBatchPayload(raw)
  if (!payload) return null
  try {
    const parsed: unknown = JSON.parse(payload)
    if (!Array.isArray(parsed) || !parsed.every(isRecord)) return null
    return parsed
  } catch {
    return null
  }
}

function batchArgsText(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return '—'
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch {
      return trimmed
    }
  }
  if (isRecord(value)) {
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

export function describePlatformCommand(
  line: string,
  t: (key: string, ...args: Array<string | number>) => string,
): CommandOverview {
  const raw = line.trim()
  if (/^batch(?:\s|$)/i.test(raw)) {
    const changes = parseBatchCommand(raw)
    if (changes) {
      const args: CommandArgView[] = changes.map((change, index) => {
        const field = typeof change.field === 'string' ? change.field.trim() : ''
        const key = typeof change.key === 'string' ? change.key.trim() : ''
        const action = field.includes('.')
          ? field.slice(field.lastIndexOf('.') + 1)
          : field
        const parts = [t('shell.ai.command_n', index + 1)]
        if (key) parts.push(`(${key})`)
        if (action) parts.push(`· ${humanizeAction(action)}`)
        return {
          key: `batch:${index}`,
          label: parts.join(' '),
          value: batchArgsText(change.args),
        }
      })
      const title = t('shell.ai.batch_changes', changes.length)
      return {
        summary: `batch ${changes.length}`,
        title: title === 'shell.ai.batch_changes' ? `Atomic save · ${changes.length} changes` : title,
        subtitle: 'platformSaveBatch',
        args,
        raw,
        showRaw: false,
      }
    }
  }
  const tokens = tokenizeShell(raw)
  if (!tokens.length) {
    return { summary: raw, title: raw, subtitle: '', args: [], raw, showRaw:false }
  }

  const command = tokens[0].toLowerCase()

  if (command === 'describe') {
    const ref = tokens[1] ?? ''
    const operation = splitOperation(ref)
    return {
      summary: ref ? `describe ${ref}` : 'describe',
      title: operation ? `Describe ${humanizeAction(operation.action)}` : 'Describe',
      subtitle: ref,
      args: parseArgTokens(tokens.slice(2), t),
      raw,
      showRaw: true,
    }
  }

  if (command === 'run' || command === 'query') {
    const ref = tokens[1] ?? ''
    const operation = splitOperation(ref)
    if (operation) {
      const args = parseArgTokens(tokens.slice(2), t)
      return {
        summary: `${command} ${ref}`,
        title: humanizeAction(operation.action),
        subtitle: ref,
        args,
        raw,
        showRaw: args.length === 0,
      }
    }
  }

  if (command === 'gql') {
    return {
      summary: 'gql mutation',
      title: 'GraphQL mutation',
      subtitle: '',
      args: [],
      raw,
      showRaw: true,
    }
  }

  if (command === 'domain') {
    const action = (tokens[1] ?? '').toLowerCase()
    const title = DOMAIN_TITLES[action] ?? `Domain ${humanizeAction(action || 'command')}`
    const hasHeredoc = raw.includes('\n') || raw.includes('<<')
    const rest = tokens.slice(2)
    const args = hasHeredoc
      ? rest.length > 0 && !rest[0].startsWith('--')
        ? [{ key: 'app', label: t('shell.ai.app_arg'), value: rest[0] }]
        : []
      : parseArgTokens(rest, t, [t('shell.ai.app_arg'), t('shell.ai.target_arg')])
    return {
      summary: action ? `domain ${action}` : 'domain',
      title,
      subtitle: action ? `domain ${action}` : '',
      args,
      raw,
      showRaw: hasHeredoc || args.length === 0,
    }
  }

  if (command === 'workflow' || command === 'job' || command === 'app') {
    const action = (tokens[1] ?? '').toLowerCase()
    const summary = action ? `${command} ${action}` : command
    const rest = tokens.slice(2)
    const args = parseArgTokens(rest, t, [t('shell.ai.target_arg')])
    return {
      summary,
      title: ACTION_TITLES[`${command} ${action}`] ?? humanizeAction(summary),
      subtitle: summary,
      args,
      raw,
      showRaw: args.length === 0,
    }
  }

  return {
    summary: raw,
    title: humanizeAction(tokens.slice(0, 2).join(' ')) || command,
    subtitle: command,
    args: parseArgTokens(tokens.slice(1), t),
    raw,
    showRaw: true,
  }
}
