import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { AppIconBadge } from '@/components/ui/app-icon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { activateAppPath, currentMenuPage, t, type Column, badgeVariants, type NavClick } from '@/lib'
import type { ModelRecord } from '@/lib/model-client'
import { KAppStatus, KCollection } from '@/k'
import { installApp, upgradeApp } from '../lib/graphql'
import { appDetailPath, appFromMenuPage } from '../lib/route'
import AppDetail from './App.page'

type AppLane = 'available' | 'installed' | 'upgrade' | 'system' | 'conflict'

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

function tableColumns(): Column<ModelRecord>[] {
  return [
    {
      key: 'title',
      label: t('appman.col.title'),
      cell: (app) => (
        <div className="flex min-w-0 items-start gap-2">
          <AppIconBadge
            icon={app.icon as string | null | undefined}
            color={app.color as string | null | undefined}
            size={28}
            className="mt-0.5"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-[var(--kg-text)]">{String(app.title ?? '')}</span>
            <span className="font-mono text-xs text-[var(--kg-text-muted)]">{String(app.name ?? '')}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'summary',
      label: t('appman.col.summary'),
      cell: (app) => (
        <span className="text-[var(--kg-text-secondary)]">{String(app.summary ?? '')}</span>
      ),
    },
    {
      key: 'version',
      label: t('appman.col.version'),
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
      label: t('appman.col.status'),
      cell: (app) => {
        const lane = laneOf(app)
        return <Badge variant={laneBadgeVariant(lane)}>{laneLabel(lane)}</Badge>
      },
    },
  ]
}

function openApp(name: string, focus = '', event?: NavClick) {
  if (!name) return
  activateAppPath(appDetailPath(name, focus), event)
}

export default function Index() {
  const [page, setPage] = useState(() => currentMenuPage())
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)

  useEffect(() => {
    const sync = () => setPage(currentMenuPage())
    window.addEventListener('popstate', sync)
    window.addEventListener('kaizengo:location', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('kaizengo:location', sync)
    }
  }, [])

  const detail = appFromMenuPage(page)
  if (detail) return <AppDetail name={detail.name} focus={detail.focus} />

  async function install(name: string) {
    setBusy(name)
    setError('')
    setMessage('')
    try {
      await installApp(name)
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      setRefreshToken((n) => n + 1)
      openApp(name)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  async function upgrade(name: string) {
    setBusy(name)
    setError('')
    setMessage('')
    try {
      const row = await upgradeApp(name)
      window.dispatchEvent(new CustomEvent('kaizengo:apps'))
      if (row.status === 'conflict' || row.migratePending || Number(row.conflictCount) > 0) {
        openApp(name, row.migratePending && !Number(row.conflictCount) ? 'migrate' : 'conflicts')
        return
      }
      setRefreshToken((n) => n + 1)
      setMessage(t('appman.upgraded', row.installedVersion || row.version))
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
          onClick={(e) => {
            e.stopPropagation()
            void install(name)
          }}
        >
          {busy === name ? '…' : t('appman.install')}
        </Button>
      )
    }
    if (lane === 'conflict') {
      return (
        <Button
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation()
            openApp(name, 'conflicts')
          }}
        >
          {t('appman.resolve')}
        </Button>
      )
    }
    if (app.upgrade || lane === 'upgrade') {
      return (
        <Button
          size="sm"
          disabled={busy !== '' && busy !== name}
          onClick={(e) => {
            e.stopPropagation()
            void upgrade(name)
          }}
        >
          {busy === name ? '…' : t('appman.upgrade')}
        </Button>
      )
    }
    return null
  }

  const tableColumnsWithOpen: Column<ModelRecord>[] = tableColumns()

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
        <Alert variant="success" className="mb-4">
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
        columns={tableColumnsWithOpen}
        keyOf={(app) => String(app.name ?? app.id)}
        itemClick="none"
        onItemClick={(app, event) => openApp(String(app.name ?? app.id ?? ''), '', event)}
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
            <div className="flex min-h-0 flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <AppIconBadge
                    icon={app.icon as string | null | undefined}
                    color={app.color as string | null | undefined}
                    size={32}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-[var(--kg-text)]">
                      {String(app.title ?? '')}
                    </h4>
                    <p className="truncate font-mono text-xs text-[var(--kg-text-muted)]">
                      {String(app.name ?? '')}
                    </p>
                  </div>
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
              {appActions(app) ? (
                <div className="mt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {appActions(app)}
                </div>
              ) : null}
            </div>
          )
        }}
      />

      <KAppStatus />
    </>
  )
}
