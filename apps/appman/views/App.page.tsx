import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { AppIconBadge } from '@/components/ui/app-icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import {
  DomainConflictResolver,
  KAppStatus,
  MigrateHintTable,
  type DomainConflictLabels,
  type MigrateHintLabels,
} from '@/k'
import { Card, navigateApp, t } from '@/lib'
import { DOMAINS_PENDING_EVENT, clearDomainsPending, readDomainsPending, type DomainsPending } from '@/lib/platform-shell'
import {
  applyDomain,
  domainDiff,
  fetchConflicts,
  fetchMigratePending,
  fetchRevisions,
  sqlForGuided,
  suggestGuided,
  type DomainConflict,
  type DomainRevision,
  type GuidedAction,
  type MigrateHint,
} from '../lib/domain'
import { fetchApps, upgradeApp, type AppRow } from '../lib/graphql'
import { appListPath } from '../lib/route'

type Side = 'ours' | 'theirs'

function conflictLabels(): DomainConflictLabels {
  return {
    ancestor: t('appman.ancestor'),
    ours: t('appman.ours'),
    theirs: t('appman.theirs'),
    unresolved: t('appman.conflict_unresolved'),
    path: t('appman.conflict_path'),
    choice: t('appman.conflict_choice'),
    summary: t('appman.conflict_summary'),
    pick: t('appman.conflict_pick'),
    groups: {
      workflows: t('appman.conflict_group_workflows'),
      models: t('appman.conflict_group_models'),
      fields: t('appman.conflict_group_fields'),
      menus: t('appman.conflict_group_menus'),
      security: t('appman.conflict_group_security'),
      other: t('appman.conflict_group_other'),
    },
  }
}

function migrateLabels(): MigrateHintLabels {
  return {
    path: t('appman.conflict_path'),
    hint: t('appman.migrate_hint'),
    stub: t('appman.migrate_stub'),
    action: t('appman.migrate_action'),
    empty: t('appman.migrate_empty'),
    rename: t('appman.migrate_rename'),
    backfill: t('appman.migrate_backfill'),
    skip: t('appman.migrate_skip'),
    custom: t('appman.migrate_custom'),
  }
}

function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item)).filter(Boolean)
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => String(item)).filter(Boolean)
  } catch {
    return []
  }
}

function rebuildMigrateSQL(
  hints: MigrateHint[],
  guided: Record<string, GuidedAction>,
  customSQL: Record<string, string>,
): { pre: string; post: string } {
  const pre: string[] = []
  const post: string[] = []
  for (const hint of hints) {
    const action = guided[hint.path] ?? suggestGuided(hint)
    const piece = sqlForGuided(hint, action, customSQL[hint.path] ?? '')
    if (!piece.sql || piece.phase === 'none') continue
    if (piece.phase === 'pre') pre.push(piece.sql)
    else post.push(piece.sql)
  }
  return { pre: pre.join('\n'), post: post.join('\n') }
}

export default function AppDetail(props: { name: string; focus?: string }) {
  const name = props.name
  const focus = props.focus ?? ''
  const [row, setRow] = useState<AppRow | null>(null)
  const [missing, setMissing] = useState(false)
  const [revisions, setRevisions] = useState<DomainRevision[]>([])
  const [conflicts, setConflicts] = useState<DomainConflict[]>([])
  const [sides, setSides] = useState<Record<string, Side>>({})
  const [hints, setHints] = useState<MigrateHint[]>([])
  const [proposedSpec, setProposedSpec] = useState('')
  const [guided, setGuided] = useState<Record<string, GuidedAction>>({})
  const [customSQL, setCustomSQL] = useState<Record<string, string>>({})
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [migratePre, setMigratePre] = useState('')
  const [migratePost, setMigratePost] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const apps = await fetchApps()
      const found = apps.find((item) => item.name === name) ?? null
      setRow(found)
      setMissing(!found)
      const [history, conflictData, pending] = await Promise.all([
        fetchRevisions(name).catch(() => ({ platformDomainRevisions: [] as DomainRevision[] })),
        fetchConflicts(name).catch(() => ({ platformDomainConflicts: [] as DomainConflict[] })),
        fetchMigratePending(name).catch(() => ({ platformDomainMigratePending: null })),
      ])
      setRevisions(history.platformDomainRevisions ?? [])
      const list = conflictData.platformDomainConflicts ?? []
      setConflicts(list)
      setSides((prev) => {
        const next: Record<string, Side> = {}
        for (const conflict of list) {
          if (prev[conflict.path]) next[conflict.path] = prev[conflict.path]
        }
        return next
      })
      const session = readDomainsPending()
      const forThis = session?.app === name ? session : null
      if (forThis) clearDomainsPending()
      const mig = pending.platformDomainMigratePending
      setProposedSpec((forThis?.proposedSpec || mig?.proposedSpec || '').trim())
      const nextHints = forThis?.migrateHints?.length ? forThis.migrateHints : (mig?.migrateHints ?? [])
      setHints(nextHints)
      setGuided((prev) => {
        const next = { ...prev }
        for (const hint of nextHints) {
          if (!next[hint.path]) next[hint.path] = suggestGuided(hint)
        }
        return next
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    const onPending = (event: Event) => {
      const pending = (event as CustomEvent<DomainsPending>).detail ?? readDomainsPending()
      if (!pending || pending.app !== name) return
      clearDomainsPending()
      if (pending.proposedSpec?.trim()) setProposedSpec(pending.proposedSpec)
      if (pending.migrateHints?.length) {
        setHints(pending.migrateHints)
        setGuided((prev) => {
          const next = { ...prev }
          for (const hint of pending.migrateHints ?? []) {
            if (!next[hint.path]) next[hint.path] = suggestGuided(hint)
          }
          return next
        })
      }
    }
    window.addEventListener(DOMAINS_PENDING_EVENT, onPending)
    return () => window.removeEventListener(DOMAINS_PENDING_EVENT, onPending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name])

  useEffect(() => {
    if (!focus || loading) return
    document.getElementById(focus)?.scrollIntoView({ block: 'start' })
  }, [focus, loading, conflicts.length, hints.length])

  useEffect(() => {
    const sql = rebuildMigrateSQL(hints, guided, customSQL)
    setMigratePre(sql.pre)
    setMigratePost(sql.post)
  }, [hints, guided, customSQL])

  async function applyChoices() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const updated = await upgradeApp(name, {
        resolutions: JSON.stringify(
          conflicts.map((conflict) => ({ path: conflict.path, side: sides[conflict.path] })),
        ),
      })
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setMessage(
        updated.status === 'conflict' || updated.migratePending
          ? t('appman.upgrade_paused')
          : t('appman.upgraded', updated.installedVersion || updated.version),
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function takeCode() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const updated = await upgradeApp(name, { force: true })
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setMessage(
        updated.migratePending
          ? t('appman.migrate_blocked')
          : t('appman.upgraded', updated.installedVersion || updated.version),
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function acceptDrift() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const updated = await upgradeApp(name, { acceptDrift: true })
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setMessage(t('appman.upgraded', updated.installedVersion || updated.version))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function analyzeSpec() {
    if (!proposedSpec.trim()) {
      setError(t('appman.migrate_need_spec'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const data = await domainDiff(proposedSpec)
      const list = data.platformDomainDiff.migrateHints ?? []
      setHints(list)
      setGuided((prev) => {
        const next = { ...prev }
        for (const hint of list) {
          if (!next[hint.path]) next[hint.path] = suggestGuided(hint)
        }
        return next
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function applyMigrate(noMigrate = false) {
    if (!proposedSpec.trim()) {
      setError(t('appman.migrate_need_spec'))
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data = await applyDomain(proposedSpec, {
        migratePre: noMigrate ? undefined : migratePre || undefined,
        migratePost: noMigrate ? undefined : migratePost || undefined,
        noMigrate,
      })
      const res = data.platformApplyDomain
      if (res.migrateRequired) {
        setHints(res.migrateHints ?? [])
        setError(t('appman.migrate_still'))
      } else {
        window.dispatchEvent(new CustomEvent('kaizengo:apps'))
        setMessage(t('appman.migrate_applied'))
        await load()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading && !row) {
    return (
      <div className="flex items-center justify-center py-12" role="status">
        <Progress indeterminate className="w-48" />
      </div>
    )
  }

  const drift = parseStringList(row?.migrationConflicts)
  const unresolved = conflicts.some((conflict) => !sides[conflict.path])
  const status = row?.status || ''

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <Button type="button" size="sm" variant="ghost" onClick={() => navigateApp(appListPath())}>
          {t('appman.back')}
        </Button>
      </div>

      {error ? <Alert variant="danger">{error}</Alert> : null}
      {message ? <Alert variant="success">{message}</Alert> : null}
      {missing ? <Alert variant="warning">{t('appman.not_found', name)}</Alert> : null}

      {row?.loadError ? (
        <Alert variant="danger">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-medium">{t('appman.load_error')}</p>
            <p className="break-words font-mono text-xs">{row.loadError}</p>
          </div>
        </Alert>
      ) : null}

      {row ? (
        <section id="overview">
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <AppIconBadge icon={row.icon} color={row.color} size={40} />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold text-[var(--kg-text)]">{row.title || row.name}</h1>
                <p className="mt-1 font-mono text-xs text-[var(--kg-text-muted)]">{row.name}</p>
              </div>
            </div>
            {status ? <Badge>{t(`appman.${status}`) || status}</Badge> : null}
          </div>
          {row.summary ? <p className="text-sm text-[var(--kg-text-secondary)]">{row.summary}</p> : null}
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[var(--kg-text-muted)]">{t('appman.code_version')}</dt>
              <dd className="font-mono">{row.version || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--kg-text-muted)]">{t('appman.installed_label')}</dt>
              <dd className="font-mono">{row.installedVersion || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--kg-text-muted)]">{t('appman.depends_label')}</dt>
              <dd>{row.depends || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--kg-text-muted)]">{t('appman.rebase_status')}</dt>
              <dd>{row.rebaseStatus || '—'}</dd>
            </div>
          </dl>
          {row.conflictCount > 0 ? (
            <p className="text-sm text-[var(--kg-warning)]">{t('appman.conflict_count', row.conflictCount)}</p>
          ) : null}
          {row.pendingMigrations > 0 ? (
            <p className="text-sm text-[var(--kg-text-muted)]">{t('appman.pending_migrations', row.pendingMigrations)}</p>
          ) : null}
        </Card>
        </section>
      ) : null}

      <section id="history" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-[var(--kg-text)]">{t('appman.history')}</h2>
        {!revisions.length ? (
          <Alert>{t('appman.history_empty')}</Alert>
        ) : (
          <div className="overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)]">
                  <th className="px-3 py-2 text-left text-xs font-semibold">{t('appman.revision')}</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold">{t('appman.source')}</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold">{t('appman.when')}</th>
                  <th className="px-3 py-2 text-left text-xs font-semibold">{t('appman.changes')}</th>
                </tr>
              </thead>
              <tbody>
                {revisions.map((rev) => (
                  <tr key={rev.revision} className="border-b border-[var(--kg-border)] align-top">
                    <td className="px-3 py-2 font-mono text-xs">{rev.revision}</td>
                    <td className="px-3 py-2 font-mono text-xs">{rev.source || '—'}</td>
                    <td className="px-3 py-2 text-xs text-[var(--kg-text-muted)]">{rev.createdAt || '—'}</td>
                    <td className="px-3 py-2 text-xs text-[var(--kg-text-secondary)]">
                      {(rev.changes ?? []).join(', ') || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="conflicts" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-[var(--kg-text)]">{t('appman.conflicts_heading')}</h2>
        <p className="text-sm text-[var(--kg-text-secondary)]">{t('appman.conflicts_body')}</p>
        {!conflicts.length ? (
          <Alert>{t('appman.no_conflicts')}</Alert>
        ) : (
          <DomainConflictResolver
            conflicts={conflicts}
            sides={sides}
            labels={conflictLabels()}
            onSide={(path, side) => setSides((current) => ({ ...current, [path]: side }))}
          />
        )}
        {conflicts.length ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy || unresolved} onClick={() => void applyChoices()}>
              {t('appman.apply_resolutions')}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void takeCode()}>
              {t('appman.take_all_code')}
            </Button>
          </div>
        ) : null}
      </section>

      {drift.length ? (
        <Alert variant="warning">
          <div className="flex min-w-0 flex-col gap-2">
            <p>{t('appman.migration_drift')}</p>
            <ul className="m-0 list-disc pl-5 font-mono text-xs">
              {drift.map((version) => (
                <li key={version}>{version}</li>
              ))}
            </ul>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void acceptDrift()}>
              {t('appman.accept_drift')}
            </Button>
          </div>
        </Alert>
      ) : null}

      <section id="migrate" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-[var(--kg-text)]">{t('appman.migrate_heading')}</h2>
        <p className="text-sm text-[var(--kg-text-secondary)]">{t('appman.migrate_body')}</p>
        <MigrateHintTable
          hints={hints}
          labels={migrateLabels()}
          actionOf={(hint) => guided[hint.path] ?? suggestGuided(hint)}
          onAction={(path, action) => setGuided((current) => ({ ...current, [path]: action }))}
          sqlOf={(path) => customSQL[path] ?? ''}
          onSQL={(path, sql) => setCustomSQL((current) => ({ ...current, [path]: sql }))}
        />
        <Card className="flex flex-col gap-2 p-4">
          <Label htmlFor="proposed-spec">{t('appman.proposed_spec')}</Label>
          <Textarea
            id="proposed-spec"
            rows={8}
            className="font-mono text-xs"
            value={proposedSpec}
            onChange={(e) => setProposedSpec(e.target.value)}
          />
          <div>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void analyzeSpec()}>
              {t('appman.analyze')}
            </Button>
          </div>
        </Card>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy || !proposedSpec.trim()} onClick={() => void applyMigrate(false)}>
            {t('appman.migrate_apply')}
          </Button>
          <Button type="button" size="sm" variant="secondary" disabled={busy || !proposedSpec.trim()} onClick={() => void applyMigrate(true)}>
            {t('appman.migrate_skip_apply')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAdvancedOpen((open) => !open)}>
            {advancedOpen ? t('appman.migrate_hide_advanced') : t('appman.migrate_advanced')}
          </Button>
        </div>
        {advancedOpen ? (
          <Card className="flex flex-col gap-3 p-4">
            <div>
              <Label htmlFor="migrate-pre">{t('appman.migrate_pre')}</Label>
              <Textarea id="migrate-pre" rows={4} className="mt-1 font-mono text-xs" value={migratePre} onChange={(e) => setMigratePre(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="migrate-post">{t('appman.migrate_post')}</Label>
              <Textarea id="migrate-post" rows={4} className="mt-1 font-mono text-xs" value={migratePost} onChange={(e) => setMigratePost(e.target.value)} />
            </div>
          </Card>
        ) : null}
      </section>

      <KAppStatus />
    </div>
  )
}
