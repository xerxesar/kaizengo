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
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { showToast } from '@/components/ui/toast'
import { t } from '@/lib'
import {
  describePlatformCommand,
  platformCommandLines,
  type CommandOverview,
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
type PlatformShellResult = PlatformCommandResult & { results?: PlatformCommandResult[] }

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
              <th key={column}>{column}</th>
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
    if (entries.every(([, value]) => isPrimitive(value))) {
      return (
        <div className="kg-ai-result">
          <dl className="kg-ai-result-kv">
            {entries.map(([key, value]) => (
              <div key={key} className="kg-ai-result-kv-row">
                <dt>{key}</dt>
                <dd>{formatCell(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )
    }
    return (
      <div className="kg-ai-result">
        {entries.map(([key, value]) => (
          <section key={key} className="kg-ai-result-section">
            <div className="kg-ai-result-section-title">{key}</div>
            {Array.isArray(value) && value.length > 0 && value.every(isRecord) ? (
              <>
                <div className="kg-ai-result-summary">{resultRowsLabel(value.length)}</div>
                <TableResult rows={value} />
              </>
            ) : (
              <pre className="kg-ai-result-pre">{contentText(value)}</pre>
            )}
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
              <code className="kg-ai-batch-result-line" title={item.line ?? ''}>
                {item.line || '—'}
              </code>
              {failed ? (
                <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
                  {translateOr(t, ['shell.ai.tool_failed'], 'Failed')}
                </span>
              ) : rowCount !== null && rowCount > 0 ? (
                <span className="kg-ai-tool-chip">{resultRowsLabel(rowCount)}</span>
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
  const line = lines[0] ?? ''
  const statusType = props.status?.type ?? 'complete'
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
      ? `${overview?.summary || overview?.raw || lines[0] || ''} +${overviews.length - 1} more`
      : `${lines[0] || ''} +${lines.length - 1} more`
    : approval
      ? overview?.summary || line || fallbackSummary
      : line || fallbackSummary
  const headerTitle = lines.length ? lines.join('\n') : contentText(args)
  const batchResults = Array.isArray(result?.results) ? result.results : []
  const isBatchResult = batchResults.length > 0
  const commandCount = Math.max(lines.length, batchResults.length)
  const failedBatchCount = batchResults.filter((item) => item.ok === false).length
  const actions = useMemo(
    () => (isBatchResult ? [] : collectUiActions(result)),
    [isBatchResult, result],
  )
  const rowCount =
    !isBatchResult && Array.isArray(result?.data) ? result.data.length : null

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
            {headerLine}
          </code>
        ) : null}
        {approvalPending ? null : approval?.approved === true ? (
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
        ) : failedBatchCount > 0 && commandCount > 1 ? (
          <span className="kg-ai-tool-chip kg-ai-tool-chip-danger">
            {`${failedBatchCount} ${translateOr(t, ['shell.ai.tool_failed'], 'failed')}`}
          </span>
        ) : commandCount > 1 ? (
          <span className="kg-ai-tool-chip">{commandsLabel(commandCount)}</span>
        ) : rowCount !== null && rowCount > 0 ? (
          <span className="kg-ai-tool-chip">{resultRowsLabel(rowCount)}</span>
        ) : null}
        <span className="kg-ai-tool-chevron" aria-hidden>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>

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
                  {multiCommands ? commandsLabel(overviews.length) : overview?.title || title}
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
                    <strong className="kg-ai-approval-command-title">{item.title}</strong>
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
          {running && !hasOutput && !isBatchResult ? (
            <div className="kg-ai-tool-running">{t('shell.ai.tool_running')}</div>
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
