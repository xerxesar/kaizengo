import { useEffect, useMemo, useState } from 'react'
import {
  makeAssistantToolUI,
  useAui,
  useAuiState,
  type ToolCallMessagePartProps,
} from '@assistant-ui/react'
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  HelpCircle,
  Loader2,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { showToast } from '@/components/ui/toast'
import { t } from '@/lib'
import {
  classifyRecordAction,
  describePlatformCommand,
  humanizeField,
  platformBatchChanges,
  platformCommandLines,
  type CommandOverview,
  type RecordImpactKind,
} from '@/lib/ai-command-overview'
import { translateOr } from '@/lib/labels'
import { collectUiActions, runUiAction, type UiAction } from '@/lib/ui-actions'

type PlatformShellArgs = { line?: unknown; commands?: unknown }
type PlatformCommandResult = {
  line?: string
  ok?: boolean
  output?: string
  data?: unknown
  error?: string
  changed?: boolean
}
type ToolProgress = {
  kind?: string
  phase?: string
  line?: string
  command?: number
  commandTotal?: number
  completedCommands?: number
  index?: number
  completed?: number
  total?: number
  field?: string
  key?: string
  startedAt?: number
  deadlineAt?: number
}
type PlatformShellResult = PlatformCommandResult & {
  results?: PlatformCommandResult[]
  progress?: ToolProgress
  timedOut?: boolean
}

function contentText(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPrimitive(value: unknown): boolean {
  return value == null || ['string', 'number', 'boolean'].includes(typeof value)
}

/** Values that render cleanly inline in a key/value grid. */
function isSimpleValue(value: unknown): boolean {
  if (isPrimitive(value)) return true
  return Array.isArray(value) && value.every(isPrimitive)
}

function formatCell(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'string') return value || '—'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) && value.every(isPrimitive)) {
    return value.length ? value.map((item) => formatCell(item)).join(', ') : '—'
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function resultRowsLabel(count: number): string {
  const key = 'shell.ai.result_rows'
  const translated = t(key, count)
  return translated === key ? `${count} rows` : translated
}

type RecordImpact = Record<RecordImpactKind, number>

const IMPACT_META: Array<{
  kind: RecordImpactKind
  chipClass: string
  metaClass: string
  labelKey: string
  fallback: string
}> = [
  {
    kind: 'created',
    chipClass: 'kg-ai-tool-chip-ok',
    metaClass: 'is-ok',
    labelKey: 'shell.ai.impact_created_n',
    fallback: '%s created',
  },
  {
    kind: 'modified',
    chipClass: 'kg-ai-tool-chip-warn',
    metaClass: 'is-warn',
    labelKey: 'shell.ai.impact_modified_n',
    fallback: '%s modified',
  },
  {
    kind: 'deleted',
    chipClass: 'kg-ai-tool-chip-danger',
    metaClass: 'is-danger',
    labelKey: 'shell.ai.impact_deleted_n',
    fallback: '%s deleted',
  },
  {
    kind: 'fetched',
    chipClass: 'kg-ai-tool-chip-info',
    metaClass: 'is-info',
    labelKey: 'shell.ai.impact_fetched_n',
    fallback: '%s fetched',
  },
]

function emptyRecordImpact(): RecordImpact {
  return { created: 0, modified: 0, deleted: 0, fetched: 0 }
}

function addRecordImpact(target: RecordImpact, source: RecordImpact): void {
  target.created += source.created
  target.modified += source.modified
  target.deleted += source.deleted
  target.fetched += source.fetched
}

function hasRecordImpact(impact: RecordImpact): boolean {
  return impact.created + impact.modified + impact.deleted + impact.fetched > 0
}

function fetchedCount(data: unknown): number {
  if (Array.isArray(data)) return data.length
  if (isRecord(data)) return 1
  return 0
}

function commandRecordImpact(
  line: string,
  result: PlatformCommandResult | undefined,
): RecordImpact {
  const impact = emptyRecordImpact()
  if (!result || result.ok === false) return impact
  const raw = line.trim()
  if (!raw) return impact

  if (/^batch(?:\s|$)/i.test(raw)) {
    for (const change of platformBatchChanges(raw)) {
      const kind = classifyRecordAction(change.field) ?? 'modified'
      impact[kind] += 1
    }
    return impact
  }

  const tokens = raw.split(/\s+/)
  const command = (tokens[0] ?? '').toLowerCase()
  if (command === 'query' || command === 'export') {
    impact.fetched = fetchedCount(result.data)
    return impact
  }
  if (command === 'run') {
    const kind = classifyRecordAction(tokens[1] ?? '') ?? (result.changed ? 'modified' : null)
    if (kind) impact[kind] += 1
    else if (result.data !== undefined && result.data !== null) {
      impact.fetched = fetchedCount(result.data)
    }
    return impact
  }
  if (command === 'gql') {
    if (result.changed) impact.modified += 1
    else impact.fetched = fetchedCount(result.data)
    return impact
  }

  const kind = classifyRecordAction(raw)
  if (kind === 'fetched') {
    impact.fetched = fetchedCount(result.data)
  } else if (kind) {
    impact[kind] += 1
  } else if (result.changed) {
    impact.modified += 1
  }
  return impact
}

function ImpactChips({
  impact,
  variant = 'chip',
}: {
  impact: RecordImpact
  variant?: 'chip' | 'meta'
}) {
  return (
    <>
      {IMPACT_META.map((item) => {
        const count = impact[item.kind]
        if (!count) return null
        const label = translatedFormat(item.labelKey, item.fallback, count)
        return variant === 'meta' ? (
          <span key={item.kind} className={`kg-ai-tool-meta-item ${item.metaClass}`}>
            {label}
          </span>
        ) : (
          <span key={item.kind} className={`kg-ai-tool-chip ${item.chipClass}`}>
            {label}
          </span>
        )
      })}
    </>
  )
}

function commandsLabel(count: number): string {
  const key = 'shell.ai.commands_n'
  const translated = t(key, count)
  return translated === key || !translated ? `${count} commands` : translated
}

function commandLabel(index: number): string {
  const key = 'shell.ai.command_n'
  const translated = t(key, index)
  return translated === key || !translated ? `Command ${index}` : translated
}

function approvalReviewLabel(count: number): string {
  const key = 'shell.ai.approval_review_batch'
  const translated = t(key, count)
  return translated === key || !translated
    ? `Review the ${count} changes and approve them to run as you, or deny them.`
    : translated
}

function translatedFormat(key: string, fallback: string, ...args: Array<string | number>): string {
  const translated = t(key, ...args)
  if (translated && translated !== key) return translated
  let index = 0
  return fallback.replace(/%[sd]/g, () => String(args[index++] ?? ''))
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`
}

function operationLabel(field: string): string {
  const trimmed = field.trim()
  const action = trimmed.includes('.') ? trimmed.slice(trimmed.lastIndexOf('.') + 1) : trimmed
  const words = action
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (!words) return trimmed
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function actionWordTone(word: string): string {
  const lower = word.toLowerCase()
  if (lower.startsWith('delete') || lower.startsWith('remove')) return 'is-danger'
  if (lower.startsWith('edit') || lower.startsWith('update')) return 'is-warn'
  if (lower.startsWith('create') || lower.startsWith('add')) return 'is-ok'
  return ''
}

/** Colors action verbs in command titles without changing their wording. */
function ActionWords({ text }: { text: string }) {
  const parts = text.split(
    /(\b(?:delete[sd]?|deleting|remove[sd]?|removing|edit(?:s|ed|ing)?|update[sd]?|updating|create[sd]?|creating|add(?:s|ed|ing)?)\b)/gi,
  )
  return (
    <>
      {parts.map((part, index) => {
        const tone = actionWordTone(part)
        return (
          <span key={index} className={tone ? `kg-action-word ${tone}` : undefined}>
            {part}
          </span>
        )
      })}
    </>
  )
}

function overviewHeadline(overview: CommandOverview | undefined): string {
  if (!overview) return ''
  const title = overview.title || overview.summary || overview.subtitle || ''
  if (title && overview.subtitle && overview.subtitle !== title && overview.subtitle !== overview.summary) {
    return `${title} · ${overview.subtitle}`
  }
  return title || overview.summary || overview.raw
}

function progressFractions(progress: ToolProgress): {
  percent: number | null
  indeterminate: boolean
} {
  const commandTotal =
    progress.commandTotal && progress.commandTotal > 0 ? progress.commandTotal : 1
  const completedCommands = Math.max(
    0,
    Math.min(progress.completedCommands ?? 0, commandTotal),
  )
  const total = progress.total ?? 0
  const completed = progress.completed ?? 0
  const batchFinishing =
    progress.phase === 'batch_commit' || progress.phase === 'batch_done'
  const batchPercent =
    progress.kind === 'batch' && total > 0
      ? Math.max(0, Math.min(100, ((batchFinishing ? total : completed) / total) * 100))
      : null
  if (commandTotal > 1) {
    const within = batchPercent !== null ? batchPercent / 100 : 0
    const fraction = (completedCommands + within) / commandTotal
    return { percent: Math.max(0, Math.min(100, fraction * 100)), indeterminate: false }
  }
  if (batchPercent !== null) return { percent: batchPercent, indeterminate: false }
  return { percent: null, indeterminate: true }
}

function progressChip(progress: ToolProgress): string {
  const total = progress.total ?? 0
  if (progress.kind === 'batch' && total > 0) {
    const completed =
      progress.phase === 'batch_commit' || progress.phase === 'batch_done'
        ? total
        : Math.max(0, progress.completed ?? 0)
    return `${completed}/${total}`
  }
  const commandTotal = progress.commandTotal ?? 0
  if (commandTotal > 1) {
    const completed = Math.max(
      0,
      Math.min(progress.completedCommands ?? 0, commandTotal),
    )
    return `${completed}/${commandTotal}`
  }
  return ''
}

function progressLabel(progress: ToolProgress): string {
  if (progress.kind === 'batch') {
    if (progress.phase === 'batch_commit' || progress.phase === 'batch_done') {
      return translateOr(t, ['shell.ai.batch_committing'], 'Committing transaction…')
    }
    if (progress.phase === 'batch_start') {
      return translateOr(t, ['shell.ai.batch_starting'], 'Starting batch…')
    }
    const index = progress.index ?? 0
    const total = progress.total ?? 0
    const base =
      index > 0 && total > 0
        ? translatedFormat('shell.ai.batch_progress', 'Change %s of %s', index, total)
        : translateOr(t, ['shell.ai.batch_starting'], 'Starting batch…')
    const action = progress.field ? operationLabel(progress.field) : ''
    const key = progress.key ? ` (${progress.key})` : ''
    return action ? `${base} · ${action}${key}` : base
  }
  const command = progress.command ?? 0
  const commandTotal = progress.commandTotal ?? 0
  if (commandTotal > 1 && command > 0) {
    return translatedFormat(
      'shell.ai.command_progress',
      'Command %s of %s',
      command,
      commandTotal,
    )
  }
  return translateOr(t, ['shell.ai.tool_running'], 'Running…')
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

function CancelRunButton() {
  const aui = useAui()
  const [cancelling, setCancelling] = useState(false)

  async function cancel() {
    if (cancelling) return
    setCancelling(true)
    try {
      await Promise.resolve(aui.thread.cancelRun())
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'danger')
    } finally {
      setCancelling(false)
    }
  }

  return (
    <button
      type="button"
      className="kg-ai-progress-cancel"
      disabled={cancelling}
      onClick={() => void cancel()}
    >
      {cancelling ? (
        <Loader2 size={12} className="kg-ai-spin" aria-hidden />
      ) : (
        <Square size={11} aria-hidden />
      )}
      {translateOr(t, ['shell.ai.cancel'], 'Cancel')}
    </button>
  )
}

function ToolProgressView({
  progress,
  canCancel,
}: {
  progress: ToolProgress
  canCancel?: boolean
}) {
  const now = useNow(true)
  const fractions = progressFractions(progress)
  const label = progressLabel(progress)
  const startedAt = progress.startedAt ?? 0
  const deadlineAt = progress.deadlineAt ?? 0
  const elapsed = startedAt > 0 ? Math.max(0, now - startedAt) : null
  const remaining = deadlineAt > 0 ? Math.max(0, deadlineAt - now) : null
  const timing: string[] = []
  if (elapsed !== null) {
    timing.push(
      translatedFormat('shell.ai.progress_elapsed', 'Elapsed %s', formatDuration(elapsed)),
    )
  }
  if (remaining !== null) {
    timing.push(
      remaining <= 0
        ? translateOr(t, ['shell.ai.progress_timing_out'], 'Timing out…')
        : translatedFormat(
            'shell.ai.progress_remaining',
            '%s left',
            formatDuration(remaining),
          ),
    )
  }

  return (
    <div className="kg-ai-progress" data-phase={progress.phase ?? ''}>
      <div className="kg-ai-progress-head">
        <span className="kg-ai-progress-label" title={label}>
          <ActionWords text={label} />
        </span>
        <span className="kg-ai-progress-side">
          {timing.length ? (
            <span className="kg-ai-progress-timing">
              {timing.map((item, index) => (
                <span key={`${index}:${item}`}>{item}</span>
              ))}
            </span>
          ) : null}
          {canCancel ? <CancelRunButton /> : null}
        </span>
      </div>
      <Progress
        value={fractions.indeterminate ? undefined : fractions.percent ?? 0}
        indeterminate={fractions.indeterminate}
        aria-label={label}
      />
    </div>
  )
}

function TableResult({ rows }: { rows: Record<string, unknown>[] }) {
  const columns = useMemo(() => {
    const seen = new Set<string>()
    const cols: string[] = []
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (seen.has(key)) continue
        seen.add(key)
        cols.push(key)
      }
    }
    return cols
  }, [rows])

  if (!columns.length) {
    return <pre className="kg-ai-tool-output">{contentText(rows)}</pre>
  }

  return (
    <div className="kg-ai-result-table-wrap">
      <table className="kg-ai-result-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} title={column}>
                {humanizeField(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column) => {
                const text = formatCell(row[column])
                return (
                  <td key={column} title={text}>
                    {text}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function KeyValueGrid({ entries }: { entries: Array<[string, unknown]> }) {
  return (
    <dl className="kg-ai-result-kv">
      {entries.map(([key, value]) => (
        <div key={key} className="kg-ai-result-kv-row">
          <dt>{humanizeField(key)}</dt>
          <dd>{formatCell(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

function ResultSectionValue({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    if (!value.length) {
      return (
        <div className="kg-ai-result-empty-inline">
          {translateOr(t, ['shell.ai.result_empty'], 'No results')}
        </div>
      )
    }
    if (value.every(isRecord)) {
      return (
        <>
          <div className="kg-ai-result-summary">{resultRowsLabel(value.length)}</div>
          <TableResult rows={value} />
        </>
      )
    }
    return <pre className="kg-ai-result-pre">{contentText(value)}</pre>
  }
  if (isRecord(value)) {
    const entries = Object.entries(value)
    if (!entries.length) {
      return (
        <div className="kg-ai-result-empty-inline">
          {translateOr(t, ['shell.ai.result_empty'], 'No results')}
        </div>
      )
    }
    if (entries.every(([, entry]) => isSimpleValue(entry))) {
      return <KeyValueGrid entries={entries} />
    }
    return <pre className="kg-ai-result-pre">{contentText(value)}</pre>
  }
  return <pre className="kg-ai-result-pre">{contentText(value)}</pre>
}

function ResultDataView({ data }: { data: unknown }) {
  if (Array.isArray(data)) {
    if (!data.length) {
      return (
        <div className="kg-ai-result-empty">
          {translateOr(t, ['shell.ai.result_empty'], 'No results')}
        </div>
      )
    }
    if (data.every(isRecord)) {
      return (
        <div className="kg-ai-result">
          <div className="kg-ai-result-summary">{resultRowsLabel(data.length)}</div>
          <TableResult rows={data} />
        </div>
      )
    }
    return <pre className="kg-ai-tool-output">{contentText(data)}</pre>
  }

  if (isRecord(data)) {
    const entries = Object.entries(data)
    if (!entries.length) {
      return (
        <div className="kg-ai-result-empty">
          {translateOr(t, ['shell.ai.result_empty'], 'No results')}
        </div>
      )
    }
    const simpleEntries = entries.filter(([, value]) => isSimpleValue(value))
    const complexEntries = entries.filter(([, value]) => !isSimpleValue(value))
    if (!complexEntries.length) {
      return (
        <div className="kg-ai-result">
          <KeyValueGrid entries={simpleEntries} />
        </div>
      )
    }
    return (
      <div className="kg-ai-result">
        {simpleEntries.length ? <KeyValueGrid entries={simpleEntries} /> : null}
        {complexEntries.map(([key, value]) => (
          <section key={key} className="kg-ai-result-section">
            <div className="kg-ai-result-section-title">{humanizeField(key)}</div>
            <ResultSectionValue value={value} />
          </section>
        ))}
      </div>
    )
  }

  return <pre className="kg-ai-tool-output">{contentText(data)}</pre>
}

function ToolActionButtons({ actions }: { actions: UiAction[] }) {
  if (!actions.length) return null
  return (
    <div className="kg-ai-tool-actions">
      {actions.map((action, index) => (
        <button
          key={`${index}:${action.type === 'download' ? action.filename : action.label ?? ''}`}
          type="button"
          className="kg-ai-tool-open"
          onClick={() => {
            void runUiAction(action, { fromClick: true }).then((res) => {
              if (!res.ok && !res.blocked) {
                showToast(
                  res.error || translateOr(t, ['shell.ai.action_failed'], 'Could not run action'),
                  'danger',
                )
              }
            })
          }}
        >
          {action.type === 'download'
            ? `${translateOr(t, ['shell.ai.download'], 'Download')}${action.format ? ` ${action.format.toUpperCase()}` : ''}`
            : action.newTab
              ? translateOr(t, ['shell.ai.open_new_tab'], 'Open in new tab')
              : translateOr(t, ['shell.ai.open_page'], 'Open')}
        </button>
      ))}
    </div>
  )
}

function ApprovalCommandFields({ overview }: { overview: CommandOverview }) {
  return (
    <>
      {overview.args.length ? (
        <dl className="kg-ai-approval-args">
          {overview.args.map((arg) => (
            <div key={arg.key} className="kg-ai-approval-arg">
              <dt>{arg.label}</dt>
              <dd>{arg.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {overview.raw ? (
        <details className="kg-ai-approval-raw" open={overview.showRaw || undefined}>
          <summary>{translateOr(t, ['shell.ai.raw_command'], 'Raw command')}</summary>
          <pre>{overview.raw}</pre>
        </details>
      ) : null}
    </>
  )
}

function ApprovalSummary({
  overviews,
  className,
}: {
  overviews: CommandOverview[]
  className?: string
}) {
  if (!overviews.length) return null
  const shown = overviews.slice(0, 3)
  const hidden = overviews.length - shown.length
  return (
    <div className={`kg-ai-approval-summary${className ? ` ${className}` : ''}`}>
      <span className="kg-ai-approval-summary-label">
        {translateOr(t, ['shell.ai.approval_summary'], 'Summary')}
      </span>
      <ul className="kg-ai-approval-summary-list">
        {shown.map((item, index) => (
          <li key={`${index}:${item.raw}`} className="kg-ai-approval-summary-item">
            <ActionWords text={overviewHeadline(item)} />
          </li>
        ))}
        {hidden > 0 ? (
          <li className="kg-ai-approval-summary-more">
            {translatedFormat('shell.ai.more_n', '+%s more', hidden)}
          </li>
        ) : null}
      </ul>
    </div>
  )
}

function toolDisplayTitle(toolName: string): string {
  switch (toolName) {
    case 'platform_shell':
      return t('shell.ai.tool_cli')
    case 'platform_search':
      return translateOr(t, ['shell.ai.tool_search'], 'Record search')
    case 'knowledge_search':
      return translateOr(t, ['shell.ai.tool_knowledge'], 'Knowledge search')
    case 'skill_load':
      return translateOr(t, ['shell.ai.tool_skill'], 'Load skill')
    case 'memory_save':
      return translateOr(t, ['shell.ai.tool_memory'], 'Save memory')
    default:
      return toolName
  }
}

function toolArgsSummary(toolName: string, args: Record<string, unknown>): string {
  const text = (key: string) => (typeof args[key] === 'string' ? args[key] : '')
  switch (toolName) {
    case 'platform_search':
    case 'knowledge_search': {
      const query = text('query')
      return query ? `“${query}”` : ''
    }
    case 'skill_load':
      return text('name')
    case 'memory_save': {
      const key = text('key')
      const value = text('value')
      return key ? `${key}${value ? ` = ${value}` : ''}` : ''
    }
    default:
      return ''
  }
}

function CollapseButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="kg-ai-tool-footer">
      <button type="button" className="kg-ai-tool-collapse" onClick={onClick}>
        <ChevronUp size={13} aria-hidden />
        {translateOr(t, ['shell.ai.collapse'], 'Collapse')}
      </button>
    </div>
  )
}

function BatchResultView({ results }: { results: PlatformCommandResult[] }) {
  const itemActions = useMemo(() => results.map((item) => collectUiActions(item)), [results])

  return (
    <div className="kg-ai-batch-results">
      {results.map((item, index) => {
        const failed = item.ok === false
        const output = item.output ?? ''
        const errorText = item.error ?? ''
        const hasData = item.data !== undefined && item.data !== null
        const rowCount = Array.isArray(item.data) ? item.data.length : null
        const impact = commandRecordImpact(item.line ?? '', item)
        const hasImpact = hasRecordImpact(impact)
        return (
          <details
            key={`${index}:${item.line ?? ''}`}
            className="kg-ai-batch-result"
            data-status={failed ? 'error' : 'done'}
            open={failed || results.length === 1}
          >
            <summary className="kg-ai-batch-result-head">
              <span className="kg-ai-batch-result-icon" aria-hidden>
                {failed ? <AlertTriangle size={13} /> : <Check size={13} />}
              </span>
              <span className="kg-ai-batch-result-index">{index + 1}.</span>
              <span className="kg-ai-batch-result-main">
                <span className="kg-ai-batch-result-title">
                  {item.line ? (
                    <ActionWords text={describePlatformCommand(item.line, t).title} />
                  ) : (
                    '—'
                  )}
                </span>
                {item.line ? (
                  <code className="kg-ai-batch-result-line" title={item.line}>
                    {item.line}
                  </code>
                ) : null}
                {failed && (errorText || output) ? (
                  <span className="kg-ai-batch-result-error" title={errorText || output}>
                    {errorText || output}
                  </span>
                ) : null}
              </span>
              {failed ? (
                <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
                  {translateOr(t, ['shell.ai.tool_failed'], 'Failed')}
                </span>
              ) : hasImpact ? (
                <ImpactChips impact={impact} />
              ) : rowCount !== null && rowCount > 0 ? (
                <span className="kg-ai-tool-chip">{resultRowsLabel(rowCount)}</span>
              ) : null}
              {!hasImpact && item.changed ? (
                <span className="kg-ai-tool-chip kg-ai-tool-chip-ok">
                  {translateOr(t, ['shell.ai.tool_changed'], 'Changed')}
                </span>
              ) : null}
              <span className="kg-ai-batch-result-chevron" aria-hidden>
                <ChevronRight size={13} />
              </span>
            </summary>
            <div className="kg-ai-batch-result-body">
              {hasData ? (
                <ResultDataView data={item.data} />
              ) : output || errorText ? (
                <pre className={failed ? 'kg-ai-tool-output kg-ai-tool-output-error' : 'kg-ai-tool-output'}>
                  {errorText && !output ? errorText : contentText(output)}
                </pre>
              ) : (
                <div className="kg-ai-tool-running">{t('shell.ai.tool_no_output')}</div>
              )}
              <ToolActionButtons actions={itemActions[index] ?? []} />
            </div>
          </details>
        )
      })}
    </div>
  )
}

function PlatformShellToolCard(props: ToolCallMessagePartProps) {
  const [open, setOpen] = useState(false)
  const [approvalBusy, setApprovalBusy] = useState(false)
  const [approvalError, setApprovalError] = useState('')
  const args = (props.args ?? {}) as PlatformShellArgs
  const result = props.result as PlatformShellResult | undefined
  const lines = useMemo(() => platformCommandLines(args), [args.line, args.commands])
  const linesKey = lines.join('\n')
  const overviews = useMemo(
    () => lines.map((line) => describePlatformCommand(line, t)),
    [linesKey],
  )
  const isBatchCard = useMemo(
    () => lines.some((line) => /^batch(?:\s|$)/i.test(line.trim())),
    [linesKey],
  )
  const line = lines[0] ?? ''
  const statusType = props.status?.type ?? 'complete'
  const statusReason =
    props.status?.type === 'incomplete' ? props.status.reason : undefined
  const cancelled = statusType === 'incomplete' && statusReason === 'cancelled'
  const approval = props.approval
  const approvalPending = Boolean(
    approval && approval.approved === undefined && approval.resolution === undefined,
  )
  const running =
    !approvalPending &&
    (statusType === 'running' ||
      (result === undefined && !props.isError && statusType !== 'incomplete'))
  const failed =
    props.isError ||
    result?.ok === false ||
    statusType === 'incomplete' ||
    approval?.approved === false
  const errorText =
    typeof props.result === 'string' && props.isError
      ? props.result
      : typeof result?.error === 'string'
        ? result.error
        : ''
  const output = result?.output ?? (typeof props.result === 'string' ? props.result : '')
  const hasData = result?.data !== undefined && result?.data !== null
  const hasOutput = Boolean(output) || Boolean(errorText) || hasData
  const title = toolDisplayTitle(props.toolName)
  const overview = overviews[0]
  const multiCommands = overviews.length > 1
  const fallbackSummary = toolArgsSummary(props.toolName, args as Record<string, unknown>)
  const headerLine = multiCommands
    ? approval
      ? `${overviewHeadline(overview) || lines[0] || ''} +${overviews.length - 1} more`
      : `${lines[0] || ''} +${lines.length - 1} more`
    : approval
      ? overviewHeadline(overview) || line || fallbackSummary
      : line || fallbackSummary
  const headerTitle = lines.length ? lines.join('\n') : contentText(args)
  const batchResults = Array.isArray(result?.results) ? result.results : []
  const isBatchResult = batchResults.length > 0
  const commandCount = Math.max(lines.length, batchResults.length)
  const failedBatchCount = batchResults.filter((item) => item.ok === false).length
  const succeededBatchCount = batchResults.filter((item) => item.ok !== false).length
  const changedBatchCount = batchResults.filter((item) => item.changed === true).length
  const batchRowCount = batchResults.reduce(
    (total, item) => total + (Array.isArray(item.data) ? item.data.length : 0),
    0,
  )
  const changedCount = isBatchResult ? changedBatchCount : result?.changed ? 1 : 0
  const progress = result?.progress
  const progressCount = progress ? progressChip(progress) : ''
  const actions = useMemo(
    () => (isBatchResult ? [] : collectUiActions(result)),
    [isBatchResult, result],
  )
  const rowCount =
    !isBatchResult && Array.isArray(result?.data) ? result.data.length : null
  const totalImpact = useMemo(() => {
    const total = emptyRecordImpact()
    if (isBatchResult) {
      batchResults.forEach((item, index) => {
        addRecordImpact(total, commandRecordImpact(item.line ?? lines[index] ?? '', item))
      })
    } else {
      addRecordImpact(total, commandRecordImpact(line, result))
    }
    return total
  }, [isBatchResult, batchResults, lines, line, result])
  const hasImpact = hasRecordImpact(totalImpact)

  useEffect(() => {
    if (failed) setOpen(true)
  }, [failed])

  async function respondToApproval(approved: boolean) {
    setApprovalBusy(true)
    setApprovalError('')
    try {
      await props.respondToApproval(approved ? { approved: true } : { approved: false })
    } catch (e) {
      setApprovalError(e instanceof Error ? e.message : String(e))
    } finally {
      setApprovalBusy(false)
    }
  }

  return (
    <div className="kg-ai-tool" data-status={failed ? 'error' : running ? 'running' : 'done'}>
      <button
        type="button"
        className="kg-ai-tool-head"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="kg-ai-tool-icon" aria-hidden>
          {approvalPending ? (
            <ShieldAlert size={14} />
          ) : running ? (
            <Loader2 size={14} className="kg-ai-spin" />
          ) : failed ? (
            <AlertTriangle size={14} />
          ) : (
            <Check size={14} />
          )}
        </span>
        <span className="kg-ai-tool-name">{title}</span>
        {headerLine ? (
          <code className="kg-ai-tool-line" title={headerTitle}>
            <ActionWords text={headerLine} />
          </code>
        ) : null}
        {approvalPending ? null : cancelled ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {translateOr(t, ['shell.ai.cancelled'], 'Cancelled')}
          </span>
        ) : approval?.approved === true ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-ok">
            {translateOr(t, ['shell.ai.approved'], 'Approved')}
          </span>
        ) : approval?.approved === false ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {translateOr(t, ['shell.ai.denied'], 'Denied')}
          </span>
        ) : failed && !isBatchResult ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {translateOr(t, ['shell.ai.tool_failed'], 'Failed')}
          </span>
        ) : null}
        {isBatchResult && failedBatchCount > 0 ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {translatedFormat('shell.ai.tool_failed_n', '%s failed', failedBatchCount)}
          </span>
        ) : null}
        {isBatchResult && commandCount > 1 ? (
          <span className="kg-ai-tool-chip">{commandsLabel(commandCount)}</span>
        ) : null}
        {hasImpact ? (
          <ImpactChips impact={totalImpact} />
        ) : (
          <>
            {!isBatchResult && rowCount !== null && rowCount > 0 ? (
              <span className="kg-ai-tool-chip">{resultRowsLabel(rowCount)}</span>
            ) : null}
            {changedCount > 0 ? (
              <span className="kg-ai-tool-chip kg-ai-tool-chip-ok">
                {isBatchResult
                  ? translatedFormat('shell.ai.tool_changed_n', '%s changed', changedCount)
                  : translateOr(t, ['shell.ai.tool_changed'], 'Changed')}
              </span>
            ) : null}
          </>
        )}
        {result?.timedOut ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {translateOr(t, ['shell.ai.tool_timed_out'], 'Timed out')}
          </span>
        ) : null}
        {running && progress && progressCount ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-progress">
            {progressCount}
          </span>
        ) : null}
        <span className="kg-ai-tool-chevron" aria-hidden>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>

      {running && progress ? (
        <ToolProgressView progress={progress} canCancel={isBatchCard} />
      ) : null}

      {approvalPending ? (
        <div className="kg-ai-approval">
          <div className="kg-ai-approval-head">
            <div className="kg-ai-approval-heading">
              <span className="kg-ai-approval-icon" aria-hidden>
                <ShieldAlert size={15} />
              </span>
              <div className="kg-ai-approval-heading-text">
                <span className="kg-ai-approval-kicker">
                  {translateOr(t, ['shell.ai.approval_needed'], 'Approval needed')}
                </span>
                <strong className="kg-ai-approval-title">
                  {multiCommands ? (
                    commandsLabel(overviews.length)
                  ) : (
                    <ActionWords text={overview?.title || title} />
                  )}
                </strong>
                {!multiCommands && overview?.subtitle ? (
                  <code className="kg-ai-approval-subtitle">{overview.subtitle}</code>
                ) : null}
              </div>
            </div>
            <div className="kg-ai-approval-actions">
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={approvalBusy}
                onClick={() => void respondToApproval(true)}
              >
                {approvalBusy ? (
                  <Loader2 size={14} className="kg-ai-spin" aria-hidden />
                ) : (
                  <Check size={14} aria-hidden />
                )}
                {translateOr(t, ['shell.ai.approve'], 'Approve')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={approvalBusy}
                onClick={() => void respondToApproval(false)}
              >
                <X size={14} aria-hidden />
                {translateOr(t, ['shell.ai.deny'], 'Deny')}
              </Button>
            </div>
          </div>

          <ApprovalSummary overviews={overviews} />

          <p className="kg-ai-approval-desc">
            {multiCommands
              ? approvalReviewLabel(overviews.length)
              : translateOr(
                  t,
                  ['shell.ai.approval_review'],
                  'Review the change and approve it to run as you, or deny it.',
                )}
          </p>

          {multiCommands ? (
            <div className="kg-ai-approval-commands">
              {overviews.map((item, index) => (
                <section key={`${index}:${item.raw}`} className="kg-ai-approval-command">
                  <div className="kg-ai-approval-command-head">
                    <span className="kg-ai-approval-command-index">
                      {commandLabel(index + 1)}
                    </span>
                    <strong className="kg-ai-approval-command-title">
                      <ActionWords text={item.title} />
                    </strong>
                    {item.subtitle ? (
                      <code className="kg-ai-approval-subtitle">{item.subtitle}</code>
                    ) : null}
                  </div>
                  <ApprovalCommandFields overview={item} />
                </section>
              ))}
            </div>
          ) : overview ? (
            <ApprovalCommandFields overview={overview} />
          ) : null}

          {approvalError ? (
            <div className="kg-ai-approval-error">
              {translateOr(t, ['shell.ai.approval_error'], 'Could not record your decision.')}{' '}
              {approvalError}
            </div>
          ) : null}

          {open ? (
            <ApprovalSummary
              overviews={overviews}
              className="kg-ai-approval-summary-bottom"
            />
          ) : null}

          <div className="kg-ai-approval-actions kg-ai-approval-actions-bottom">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={approvalBusy}
              onClick={() => void respondToApproval(true)}
            >
              {approvalBusy ? (
                <Loader2 size={14} className="kg-ai-spin" aria-hidden />
              ) : (
                <Check size={14} aria-hidden />
              )}
              {translateOr(t, ['shell.ai.approve'], 'Approve')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={approvalBusy}
              onClick={() => void respondToApproval(false)}
            >
              <X size={14} aria-hidden />
              {translateOr(t, ['shell.ai.deny'], 'Deny')}
            </Button>
          </div>
        </div>
      ) : null}

      <ToolActionButtons actions={actions} />

      {open ? (
        <>
          {isBatchResult ? (
            <div className="kg-ai-tool-meta">
              <span className="kg-ai-tool-meta-item">{commandsLabel(commandCount)}</span>
              <span className="kg-ai-tool-meta-item is-ok">
                {translatedFormat(
                  'shell.ai.tool_succeeded_n',
                  '%s succeeded',
                  succeededBatchCount,
                )}
              </span>
              {failedBatchCount > 0 ? (
                <span className="kg-ai-tool-meta-item is-danger">
                  {translatedFormat('shell.ai.tool_failed_n', '%s failed', failedBatchCount)}
                </span>
              ) : null}
              {hasImpact ? (
                <ImpactChips impact={totalImpact} variant="meta" />
              ) : changedBatchCount > 0 ? (
                <span className="kg-ai-tool-meta-item is-changed">
                  {translatedFormat(
                    'shell.ai.tool_changed_n',
                    '%s changed',
                    changedBatchCount,
                  )}
                </span>
              ) : null}
              {!hasImpact && batchRowCount > 0 ? (
                <span className="kg-ai-tool-meta-item">{resultRowsLabel(batchRowCount)}</span>
              ) : null}
            </div>
          ) : null}
          {running ? (
            progress ? null : (
              <div className="kg-ai-tool-running">{t('shell.ai.tool_running')}</div>
            )
          ) : cancelled ? (
            <div className="kg-ai-tool-running">
              {translateOr(t, ['shell.ai.cancelled'], 'Cancelled')}
            </div>
          ) : isBatchResult ? (
            <BatchResultView results={batchResults} />
          ) : hasData ? (
            <ResultDataView data={result?.data} />
          ) : hasOutput ? (
            <pre className={failed ? 'kg-ai-tool-output kg-ai-tool-output-error' : 'kg-ai-tool-output'}>
              {errorText && !output ? errorText : contentText(output)}
            </pre>
          ) : (
            <div className="kg-ai-tool-running">{t('shell.ai.tool_no_output')}</div>
          )}
          <CollapseButton onClick={() => setOpen(false)} />
        </>
      ) : null}
    </div>
  )
}

export const PlatformShellToolUI = makeAssistantToolUI({
  toolName: 'platform_shell',
  render: (props) => <PlatformShellToolCard {...props} />,
})

export function ToolFallbackCard(props: ToolCallMessagePartProps) {
  return <PlatformShellToolCard {...props} />
}

type KnowledgeSearchRow = {
  title?: string
  source?: string
  route?: string
  app?: string
  updatedAt?: string
  content?: string
}

type KnowledgeSearchOutput = {
  ok?: boolean
  output?: string
  data?: KnowledgeSearchRow[]
}

function KnowledgeSearchToolCard(props: ToolCallMessagePartProps) {
  const [open, setOpen] = useState(false)
  const args = (props.args ?? {}) as { query?: unknown }
  const result = props.result as KnowledgeSearchOutput | undefined
  const rows = Array.isArray(result?.data) ? result.data : []
  const statusType = props.status?.type ?? 'complete'
  const running =
    statusType === 'running' ||
    (result === undefined && !props.isError && statusType !== 'incomplete')
  const failed = props.isError || result?.ok === false
  const query = typeof args.query === 'string' ? args.query : ''

  return (
    <div className="kg-ai-tool" data-status={failed ? 'error' : running ? 'running' : 'done'}>
      <button
        type="button"
        className="kg-ai-tool-head"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="kg-ai-tool-icon" aria-hidden>
          {running ? (
            <Loader2 size={14} className="kg-ai-spin" />
          ) : failed ? (
            <AlertTriangle size={14} />
          ) : (
            <BookOpen size={14} />
          )}
        </span>
        <span className="kg-ai-tool-name">{toolDisplayTitle('knowledge_search')}</span>
        {query ? (
          <code className="kg-ai-tool-line" title={query}>
            “{query}”
          </code>
        ) : null}
        {!running && !failed && rows.length > 0 ? (
          <span className="kg-ai-tool-chip">{resultRowsLabel(rows.length)}</span>
        ) : null}
        <span className="kg-ai-tool-chevron" aria-hidden>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>
      {open ? (
        <>
          {rows.length ? (
            <div className="kg-ai-knowledge-list">
              {rows.map((row, index) => (
                <article key={`${index}:${row.source ?? row.title ?? ''}`} className="kg-ai-knowledge-item">
                  <div className="kg-ai-knowledge-title">{row.title || row.source || `Result ${index + 1}`}</div>
                  <div className="kg-ai-knowledge-meta">
                    {row.source ? <code>{row.source}</code> : null}
                    {row.route ? <span>{row.route}</span> : null}
                    {row.app ? <span>{row.app}</span> : null}
                  </div>
                  {row.content ? <p className="kg-ai-knowledge-content">{row.content}</p> : null}
                </article>
              ))}
            </div>
          ) : (
            <pre className="kg-ai-tool-output">{result?.output || t('shell.ai.tool_no_output')}</pre>
          )}
          <CollapseButton onClick={() => setOpen(false)} />
        </>
      ) : null}
    </div>
  )
}

export const KnowledgeSearchToolUI = makeAssistantToolUI({
  toolName: 'knowledge_search',
  render: (props) => <KnowledgeSearchToolCard {...props} />,
})

type AskUserArgs = {
  question?: unknown
  header?: unknown
  options?: unknown
  allow_custom?: unknown
}

type AskUserOutput = {
  ok?: boolean
  data?: {
    awaiting_user?: boolean
    question?: string
    header?: string
    options?: string[]
    allow_custom?: boolean
  }
}

export const AskUserToolUI = makeAssistantToolUI({
  toolName: 'ask_user',
  render: (props) => <AskUserQuestionCard {...props} />,
})

export function AskUserQuestionCard(props: ToolCallMessagePartProps) {
  const args = (props.args ?? {}) as AskUserArgs
  const result = props.result as AskUserOutput | undefined
  const data = result?.data
  const question =
    typeof data?.question === 'string' && data.question
      ? data.question
      : typeof args.question === 'string'
        ? args.question
        : ''
  const header =
    typeof data?.header === 'string' && data.header
      ? data.header
      : typeof args.header === 'string'
        ? args.header
        : ''
  const rawOptions = Array.isArray(data?.options)
    ? data.options
    : Array.isArray(args.options)
      ? args.options
      : []
  const options = rawOptions
    .filter((option): option is string => typeof option === 'string' && option.trim() !== '')
    .slice(0, 6)
  const allowCustom =
    typeof data?.allow_custom === 'boolean'
      ? data.allow_custom
      : args.allow_custom !== false

  const aui = useAui()
  const answered = useAuiState((state) => {
    const messages = state.thread.messages
    const index = messages.findIndex(
      (message) =>
        Array.isArray(message.parts) &&
        message.parts.some(
          (part) =>
            (part as { toolCallId?: string }).toolCallId === props.toolCallId,
        ),
    )
    if (index < 0) return false
    return messages.slice(index + 1).some((message) => message.role === 'user')
  })
  const [custom, setCustom] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const done = answered || submitted

  function submit(value: string) {
    const answer = value.trim()
    if (!answer || done) return
    setSubmitted(true)
    aui.thread.append(`Answer to your question "${question}": ${answer}`)
  }

  if (!question) return null

  return (
    <div className="kg-ai-question" data-answered={done ? 'true' : 'false'}>
      <div className="kg-ai-question-head">
        <span className="kg-ai-question-icon" aria-hidden>
          <HelpCircle size={15} />
        </span>
        <div className="kg-ai-question-body">
          {header ? <div className="kg-ai-question-header">{header}</div> : null}
          <div className="kg-ai-question-text">{question}</div>
        </div>
        {done ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-ok">
            {translateOr(t, ['shell.ai.question_answered'], 'Answered')}
          </span>
        ) : null}
      </div>
      {!done ? (
        <div className="kg-ai-question-answers">
          {options.length ? (
            <div className="kg-ai-question-options">
              {options.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="kg-ai-question-option"
                  onClick={() => submit(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          ) : null}
          {allowCustom ? (
            <form
              className="kg-ai-question-form"
              onSubmit={(event) => {
                event.preventDefault()
                submit(custom)
              }}
            >
              <input
                className="kg-ai-question-input"
                value={custom}
                onChange={(event) => setCustom(event.target.value)}
                placeholder={translateOr(
                  t,
                  ['shell.ai.question_placeholder'],
                  'Type your answer…',
                )}
                aria-label={translateOr(
                  t,
                  ['shell.ai.question_placeholder'],
                  'Type your answer…',
                )}
              />
              <Button type="submit" size="sm" variant="secondary" disabled={!custom.trim()}>
                {translateOr(t, ['shell.ai.question_send'], 'Send answer')}
              </Button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
