import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { AppIconBadge } from '@/components/ui/app-icon'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Card,
  FormActions,
  collectAppCategories,
  fetchNavApps,
  orderCategoryLabels,
  t,
  type AppsMenuLayout,
  type AppsMenuSettings,
  type NavEntry,
} from '@/lib'
import { KAppStatus } from '@/k'
import { fetchAppsMenuSettings, updateAppsMenuSettings } from '../lib/graphql'

function applyLoadedSettings(
  settings: AppsMenuSettings,
  apps: NavEntry[],
): {
  layout: AppsMenuLayout
  columns: string
  categories: string[]
  hidden: Set<string>
} {
  const categories = orderCategoryLabels(
    [...collectAppCategories(apps), ...settings.categoryOrder],
    settings.categoryOrder,
  )
  return {
    layout: settings.layout,
    columns: String(settings.columns),
    categories,
    hidden: new Set(settings.hiddenApps),
  }
}

export default function AppsMenuSettingsPage() {
  const [catalog, setCatalog] = useState<NavEntry[]>([])
  const [layout, setLayout] = useState<AppsMenuLayout>('columns')
  const [columns, setColumns] = useState('3')
  const [categoryOrder, setCategoryOrder] = useState<string[]>([])
  const [hiddenApps, setHiddenApps] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function applySettings(settings: AppsMenuSettings, apps: NavEntry[]) {
    const next = applyLoadedSettings(settings, apps)
    setLayout(next.layout)
    setColumns(next.columns)
    setCategoryOrder(next.categories)
    setHiddenApps(next.hidden)
  }

  async function load() {
    setLoading(true)
    setError('')
    setSaved(false)
    try {
      const [settings, apps] = await Promise.all([
        fetchAppsMenuSettings(),
        fetchNavApps(),
      ])
      setCatalog(apps)
      applySettings(settings, apps)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  function moveCategory(index: number, delta: number) {
    setCategoryOrder((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    setSaved(false)
  }

  function setAppVisible(id: string, visible: boolean) {
    setHiddenApps((current) => {
      const next = new Set(current)
      if (visible) next.delete(id)
      else next.add(id)
      return next
    })
    setSaved(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const next = await updateAppsMenuSettings({
        layout,
        columns: Number.parseInt(columns, 10) || 3,
        categoryOrder,
        hiddenApps: Array.from(hiddenApps).sort(),
      })
      applySettings(next, catalog)
      setSaved(true)
      window.dispatchEvent(new Event('kaizengo:apps-menu'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  return (
    <>
      {error ? (
        <Alert variant="danger" className="mb-4">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label={t('shell.dismiss')}
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}
      {saved ? (
        <Alert variant="success" className="mb-4">
          <div className="min-w-0 flex-1">{t('settings.saved')}</div>
        </Alert>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label={t('shell.loading')}>
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : (
        <form className="flex max-w-4xl flex-col gap-5" onSubmit={submit}>
          <Card title={t('settings.apps.heading')}>
            <p className="m-0 text-sm text-[var(--kg-text-secondary)]">
              {t('settings.apps.description')}
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label>{t('settings.apps.layout')}</Label>
                <Select
                  value={layout}
                  onValueChange={(value) => {
                    setLayout(value as AppsMenuLayout)
                    setSaved(false)
                  }}
                >
                  <SelectTrigger aria-label={t('settings.apps.layout')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="columns">{t('settings.apps.layout_columns')}</SelectItem>
                    <SelectItem value="sections">{t('settings.apps.layout_sections')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                  {t('settings.apps.layout_hint')}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Label>{t('settings.apps.columns')}</Label>
                <Select
                  value={columns}
                  onValueChange={(value) => {
                    setColumns(value)
                    setSaved(false)
                  }}
                >
                  <SelectTrigger aria-label={t('settings.apps.columns')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['1', '2', '3', '4'].map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                  {t('settings.apps.columns_hint')}
                </p>
              </div>
            </div>
          </Card>

          <Card title={t('settings.apps.categories')}>
            <p className="m-0 text-sm text-[var(--kg-text-secondary)]">
              {t('settings.apps.categories_hint')}
            </p>
            {categoryOrder.length ? (
              <ol className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                {categoryOrder.map((category, index) => (
                  <li
                    key={category.toLocaleLowerCase()}
                    className="flex items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-3 py-2"
                  >
                    <span className="w-6 font-mono text-xs text-[var(--kg-text-muted)]">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-medium">{category}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === 0}
                      aria-label={`${t('settings.apps.move_up')}: ${category}`}
                      onClick={() => moveCategory(index, -1)}
                    >
                      <ChevronUp className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={index === categoryOrder.length - 1}
                      aria-label={`${t('settings.apps.move_down')}: ${category}`}
                      onClick={() => moveCategory(index, 1)}
                    >
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-[var(--kg-text-muted)]">
                {t('settings.apps.categories_empty')}
              </p>
            )}
          </Card>

          <Card title={t('settings.apps.apps')}>
            <p className="m-0 text-sm text-[var(--kg-text-secondary)]">
              {t('settings.apps.apps_hint')}
            </p>
            {catalog.length ? (
              <div className="mt-3 flex flex-col">
                {catalog.map((app) => {
                  const visible = !hiddenApps.has(app.id)
                  const checkboxId = `apps-menu-visible-${app.id}`
                  return (
                    <div
                      key={app.id}
                      className="flex items-start gap-3 border-b border-[var(--kg-border-subtle)] py-3 last:border-0"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={visible}
                        onCheckedChange={(value) => setAppVisible(app.id, value === true)}
                        aria-label={app.title}
                        className="mt-1"
                      />
                      <AppIconBadge icon={app.icon} color={app.color} size={32} />
                      <label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer">
                        <span className="flex flex-wrap items-baseline gap-2">
                          <span className="text-sm font-medium text-[var(--kg-text)]">
                            {app.title}
                          </span>
                          <span className="font-mono text-xs text-[var(--kg-text-muted)]">
                            {app.id}
                          </span>
                          {app.categories?.length ? (
                            <span className="text-xs text-[var(--kg-text-muted)]">
                              {app.categories.join(' · ')}
                            </span>
                          ) : null}
                        </span>
                        {app.summary ? (
                          <span className="mt-0.5 line-clamp-2 block text-xs text-[var(--kg-text-muted)]">
                            {app.summary}
                          </span>
                        ) : null}
                      </label>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="mt-3 text-sm text-[var(--kg-text-muted)]">
                {t('settings.apps.no_apps')}
              </p>
            )}
          </Card>

          <FormActions>
            <Button type="submit" disabled={saving}>
              {saving ? '…' : t('settings.save')}
            </Button>
          </FormActions>
        </form>
      )}

      <KAppStatus />
    </>
  )
}
