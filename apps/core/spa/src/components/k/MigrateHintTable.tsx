import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

export type MigrateHintItem = {
  path: string
  hint: string
  stub: string
}

export type MigrateGuidedAction = 'rename' | 'backfill' | 'skip' | 'custom'

const ACTIONS: MigrateGuidedAction[] = ['rename', 'backfill', 'skip', 'custom']

export type MigrateHintLabels = {
  path: string
  hint: string
  stub: string
  action: string
  empty: string
  rename: string
  backfill: string
  skip: string
  custom: string
}

export function MigrateHintTable(props: {
  hints: MigrateHintItem[]
  actionOf: (hint: MigrateHintItem) => MigrateGuidedAction
  onAction: (path: string, action: MigrateGuidedAction) => void
  sqlOf: (path: string) => string
  onSQL: (path: string, sql: string) => void
  labels: MigrateHintLabels
}) {
  const { hints, actionOf, onAction, sqlOf, onSQL, labels } = props
  const actionLabel: Record<MigrateGuidedAction, string> = {
    rename: labels.rename,
    backfill: labels.backfill,
    skip: labels.skip,
    custom: labels.custom,
  }

  if (!hints.length) {
    return (
      <div className="rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-6 py-8 text-center text-sm text-[var(--kg-text-secondary)]">
        {labels.empty}
      </div>
    )
  }

  return (
    <div className="overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]">
      <table className="w-full min-w-[56rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)]">
            <th className="px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">{labels.path}</th>
            <th className="px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">{labels.hint}</th>
            <th className="px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">{labels.stub}</th>
            <th className="px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">{labels.action}</th>
          </tr>
        </thead>
        <tbody>
          {hints.map((hint) => {
            const action = actionOf(hint)
            const showSQL = action === 'custom' || action === 'rename' || action === 'backfill'
            return (
              <tr key={hint.path} className="border-b border-[var(--kg-border)] align-top">
                <td className="max-w-[14rem] px-3 py-2 font-mono text-xs text-[var(--kg-text)]" title={hint.path}>
                  {hint.path}
                </td>
                <td className="max-w-[18rem] px-3 py-2 text-sm text-[var(--kg-text-secondary)]">{hint.hint}</td>
                <td className="px-3 py-2">
                  <pre className="max-h-24 max-w-[20rem] overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-[var(--kg-text)]">
                    {hint.stub || '—'}
                  </pre>
                </td>
                <td className="min-w-[16rem] px-3 py-2">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1">
                      {ACTIONS.map((id) => (
                        <Button
                          key={id}
                          type="button"
                          size="sm"
                          variant={action === id ? 'primary' : 'secondary'}
                          aria-pressed={action === id}
                          onClick={() => onAction(hint.path, id)}
                        >
                          {actionLabel[id]}
                        </Button>
                      ))}
                    </div>
                    {showSQL ? (
                      <Textarea
                        rows={3}
                        className="font-mono text-xs"
                        value={sqlOf(hint.path)}
                        placeholder={hint.stub}
                        onChange={(event) => onSQL(hint.path, event.target.value)}
                      />
                    ) : null}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
