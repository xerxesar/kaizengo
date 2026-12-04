import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { t, cn, type Column, badgeVariants } from '@/lib'
import type { ModelRecord } from '@/lib/model-client'
import { KAppStatus, KCollection } from '@/k'
import { installApp, upgradeApp, type AppRow, type UpgradeOptions } from '../lib/graphql'

type AppLane = 'available' | 'installed' | 'upgrade' | 'system' | 'conflict'
type Side = 'ours' | 'theirs'

type Conflict = {
  path: string
  ancestor?: string
  ours: string
  theirs: string
}

type Resolver = {
  name: string
  title: string
  conflicts: Conflict[]
  drift: string[]
  migratePending: boolean
}

function laneOf(row: ModelRecord): AppLane {
  const status = String(row.status ?? '')
  if (
    status === 'system' ||
    status === 'upgrade' ||
    status === 'installed' ||
    status === 'available' ||
    status === 'conflict'
  ) {
    return status
  }
  if (row.migratePending || Number(row.conflictCount) > 0) return 'conflict'
  if (row.autoInstall) return 'system'
  if (row.upgrade) return 'upgrade'
  if (row.installed) return 'installed'
  return 'available'
}

function laneLabel(lane: string): string {
  switch (lane) {
    case 'system':
      return t('appman.system')
    case 'upgrade':
      return t('appman.upgrade')
    case 'installed':
      return t('appman.installed')
    case 'available':
      return t('appman.available')
    case 'conflict':
      return t('appman.conflict')
    default:
      return lane
  }
}

function laneBadgeVariant(lane: string): keyof typeof badgeVariants {
  switch (lane) {
    case 'system':
      return 'muted'
    case 'upgrade':
      return 'warning'
    case 'conflict':
      return 'danger'
    case 'installed':
      return 'success'
    default:
      return 'default'
  }
}

function parseConflicts(raw: unknown): Conflict[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as Conflict[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item.path === 'string' && item.path !== '')
  } catch {
    return []
  }
}

function parseStringList(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => String(item)).filter(Boolean)
  } catch {
    return []
  }
}

function resolverFrom(row: AppRow): Resolver | null {
  const conflicts = parseConflicts(row.conflicts)
  const drift = parseStringList(row.migrationConflicts)
  if (!conflicts.length && !drift.length && !row.migratePending && row.status !== 'conflict') {
    return null
  }
  return {
    name: row.name,
    title: row.title || row.name,
    conflicts,
    drift,
    migratePending: row.migratePending,
  }
}

const tableColumns: Column<ModelRecord>[] = [
  {
    key: 'title',
    label: 'Title',
    cell: (app) => (
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium text-[var(--kg-text)]">{String(app.title ?? '')}</span>
        <span className="font-mono text-xs text-[var(--kg-text-muted)]">{String(app.name ?? '')}</span>
      </div>
    ),
  },
  {
    key: 'summary',
    label: 'Summary',
    cell: (app) => (
      <span className="text-[var(--kg-text-secondary)]">{String(app.summary ?? '')}</span>
    ),
  },
  {
    key: 'version',
    label: 'Version',
    mono: true,
    cell: (app) => {
      const version = String(app.version ?? '')
      const installed = app.installedVersion != null ? String(app.installedVersion) : ''
      return (
        <span>
          {version}
          {installed && installed !== version ? ` · ${installed}` : ''}
        </span>
      )
    },
  },
  {
    key: 'status',
    label: 'Status',
    cell: (app) => {
      const lane = laneOf(app)
      return <Badge variant={laneBadgeVariant(lane)}>{laneLabel(lane)}</Badge>
    },
  },
]

export default function Index() {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [resolver, setResolver] = useState<Resolver | null>(null)
  const [sides, setSides] = useState<Record<string, Side>>({})

  async function install(name: string) {
    setBusy(name)
    setError('')
    setMessage('')
    try {
      await installApp(name)
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setRefreshToken((n) => n + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  async function upgrade(name: string, opts?: UpgradeOptions) {
    setBusy(name)
    setError('')
    setMessage('')
    try {
      const row = await upgradeApp(name, opts)
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setRefreshToken((n) => n + 1)
      const next = resolverFrom(row)
      if (next) {
        setMessage(next.migratePending && !next.conflicts.length && !next.drift.length
          ? t('appman.migrate_blocked')
          : t('appman.upgrade_paused'))
        setResolver(next)
        setSides((prev) => {
          const keep: Record<string, Side> = {}
          for (const conflict of next.conflicts) {
            const side = prev[conflict.path]
            if (side) keep[conflict.path] = side
          }
          return keep
        })
      } else {
        setResolver(null)
        setSides({})
        setMessage(t('appman.upgraded', row.installedVersion || row.version))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  function appActions(app: ModelRecord) {
    const name = String(app.name ?? app.id ?? '')
    const lane = laneOf(app)
    if (!app.installed) {
      if (app.autoInstall) return null
      return (
        <Button
          size="sm"
          disabled={busy !== '' && busy !== name}
          onClick={() => void install(name)}
        >
          {busy === name ? '…' : t('appman.install')}
        </Button>
      )
    }
    if (app.upgrade || lane === 'upgrade' || lane === 'conflict') {
      const resolve = lane === 'conflict'
      return (
        <Button
          size="sm"
          variant={resolve ? 'secondary' : 'primary'}
          disabled={busy !== '' && busy !== name}
          onClick={() => void upgrade(name)}
        >
          {busy === name ? '…' : resolve ? t('appman.resolve') : t('appman.upgrade')}
        </Button>
      )
    }
    return null
  }

  const unresolved = resolver?.conflicts.some((conflict) => !sides[conflict.path]) ?? true

  return (
    <>
      <p className="mb-4 text-sm leading-relaxed text-[var(--kg-text-secondary)]">
        {t('appman.subtitle')}
      </p>

      {error ? (
        <Alert variant="danger" className="mb-4">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label={t('appman.dismiss')}
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}
      {message ? (
        <Alert variant={resolver ? 'warning' : 'success'} className="mb-4">
          <div className="min-w-0 flex-1">{message}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label={t('appman.dismiss')}
            onClick={() => setMessage('')}
          >
            ×
          </button>
        </Alert>
      ) : null}

      <KCollection
        query="appman.apps"
        paginated
        searchable
        groupByField="status"
        views={['table', 'kanban', 'chart', 'pivot']}
        defaultView="kanban"
        columns={tableColumns}
        keyOf={(app) => String(app.name ?? app.id)}
        actions={(app) => appActions(app)}
        emptyMessage={t('appman.empty')}
        refreshToken={refreshToken}
        onerror={setError}
        card={(app) => {
          const lane = laneOf(app)
          const depends = String(app.depends ?? '')
          const installedVersion =
            app.installedVersion != null ? String(app.installedVersion) : ''
          const pending = Number(app.pendingMigrations ?? 0)
          const conflictCount = Number(app.conflictCount ?? 0)
          return (
            <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate text-sm font-semibold text-[var(--kg-text)]">
                    {String(app.title ?? '')}
                  </h4>
                  <p className="truncate font-mono text-xs text-[var(--kg-text-muted)]">
                    {String(app.name ?? '')}
                  </p>
                </div>
                <Badge variant={laneBadgeVariant(lane)} className="shrink-0">
                  {laneLabel(lane)}
                </Badge>
              </div>
              <p
                className="line-clamp-2 text-sm leading-relaxed text-[var(--kg-text-secondary)]"
                title={String(app.summary ?? '')}
              >
                {String(app.summary ?? '')}
              </p>
              <p className="m-0 truncate text-xs text-[var(--kg-text-muted)]">
                {t('appman.version', String(app.version ?? ''))}
                {installedVersion && installedVersion !== String(app.version ?? '')
                  ? ` · ${t('appman.installed_version', installedVersion)}`
                  : ''}
              </p>
              {app.autoInstall && lane !== 'system' ? (
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('appman.system')}</p>
              ) : null}
              {pending > 0 ? (
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                  {t('appman.pending_migrations', pending)}
                </p>
              ) : null}
              {conflictCount > 0 ? (
                <p className="m-0 text-xs text-[var(--kg-warning)]">
                  {t('appman.conflict_count', conflictCount)}
                </p>
              ) : null}
              {depends ? (
                <p className="m-0 truncate text-xs text-[var(--kg-text-muted)]">
                  {t('appman.depends', depends)}
                </p>
              ) : null}
              {appActions(app) ? <div className="mt-1 shrink-0">{appActions(app)}</div> : null}
            </div>
          )
        }}
      />

      <Dialog
        open={resolver != null}
        className="max-w-3xl"
        onOpenChange={(open) => {
          if (!open) setResolver(null)
        }}
      >
        {resolver ? (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('appman.conflicts_title', resolver.title)}</DialogTitle>
              <p className="mt-1 text-sm text-[var(--kg-text-secondary)]">{t('appman.conflicts_body')}</p>
            </DialogHeader>
            <div className="flex flex-col gap-4 px-5 py-4">
              {resolver.conflicts.map((conflict) => (
                <div key={conflict.path} className="flex flex-col gap-2">
                  <div className="font-mono text-sm font-medium text-[var(--kg-text)]">{conflict.path}</div>
                  <div className="grid gap-2 md:grid-cols-3">
                    <SideChoice label={t('appman.ancestor')} value={conflict.ancestor || '—'} />
                    <SideChoice
                      label={t('appman.ours')}
                      value={conflict.ours}
                      active={sides[conflict.path] === 'ours'}
                      onPick={() => setSides((current) => ({ ...current, [conflict.path]: 'ours' }))}
                    />
                    <SideChoice
                      label={t('appman.theirs')}
                      value={conflict.theirs}
                      active={sides[conflict.path] === 'theirs'}
                      onPick={() => setSides((current) => ({ ...current, [conflict.path]: 'theirs' }))}
                    />
                  </div>
                </div>
              ))}
              {resolver.drift.length ? (
                <Alert variant="warning">
                  <div className="flex min-w-0 flex-col gap-2">
                    <p>{t('appman.migration_drift')}</p>
                    <ul className="m-0 list-disc pl-5 font-mono text-xs">
                      {resolver.drift.map((version) => (
                        <li key={version}>{version}</li>
                      ))}
                    </ul>
                  </div>
                </Alert>
              ) : null}
              {resolver.migratePending ? (
                <Alert variant="warning">{t('appman.migrate_blocked')}</Alert>
              ) : null}
            </div>
            <DialogFooter className="flex-wrap">
              {resolver.conflicts.length ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy !== '' || unresolved}
                    onClick={() =>
                      void upgrade(resolver.name, {
                        resolutions: JSON.stringify(
                          resolver.conflicts.map((conflict) => ({
                            path: conflict.path,
                            side: sides[conflict.path],
                          })),
                        ),
                      })
                    }
                  >
                    {t('appman.apply_resolutions')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy !== ''}
                    onClick={() => void upgrade(resolver.name, { force: true })}
                  >
                    {t('appman.take_all_code')}
                  </Button>
                </>
              ) : null}
              {resolver.drift.length ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy !== ''}
                  onClick={() => void upgrade(resolver.name, { acceptDrift: true })}
                >
                  {t('appman.accept_drift')}
                </Button>
              ) : null}
              {resolver.migratePending ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate('/settings/domains')}
                >
                  {t('appman.open_domains')}
                </Button>
              ) : null}
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>

      <KAppStatus />
    </>
  )
}

function SideChoice(props: { label: string; value: string; active?: boolean; onPick?: () => void }) {
  return (
    <button
      type="button"
      disabled={!props.onPick}
      onClick={props.onPick}
      className={cn(
        'rounded-[var(--kg-radius)] border p-2 text-left',
        props.active
          ? 'border-[var(--kg-primary)] bg-[var(--kg-surface-hover)]'
          : 'border-[var(--kg-border)]',
        props.onPick ? 'cursor-pointer' : 'cursor-default opacity-80',
      )}
    >
      <div className="mb-1 text-xs font-medium text-[var(--kg-text-muted)]">{props.label}</div>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">
        {props.value}
      </pre>
    </button>
  )
}
