import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ExternalLink,
  Globe,
  LayoutDashboard,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { confirmDelete, navigateApp, requestConfirm, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import { MediaUploadInput } from './MediaUploadInput'
import { THEME_COLOR_FIELDS } from './theme'
import {
  DISCARD_SITE,
  POST_SITE,
  REVISE_SITE,
  SITES_QUERY,
  deleteSiteDist,
  formatDate,
  parseJsonMap,
  parseStringList,
  rememberActiveSite,
  siteBaseLabel,
  siteContentPath,
  sitePath,
  reloadSiteSeed,
  slugify,
  uploadSiteDist,
  type SiteRecord,
} from './content-api'

type SiteDraft = {
  id: string
  name: string
  slug: string
  domain: string
  rootMode: boolean
  title: string
  description: string
  logo: string
  favicon: string
  defaultLocale: string
  localesText: string
  active: boolean
  devMode: boolean
  theme: Record<string, unknown>
  seo: Record<string, unknown>
  serveMode: string
  proxyUrl: string
}

function emptyDraft(): SiteDraft {
  return {
    id: '',
    name: '',
    slug: '',
    domain: '',
    rootMode: false,
    title: '',
    description: '',
    logo: '',
    favicon: '',
    defaultLocale: 'en',
    localesText: 'en',
    active: true,
    devMode: false,
    theme: { primaryColor: '#0f62fe', fontFamily: 'Inter, system-ui, sans-serif', borderRadius: 8 },
    seo: {},
    serveMode: 'dist',
    proxyUrl: '',
  }
}

function draftFromSite(site: SiteRecord): SiteDraft {
  return {
    id: site.id,
    name: site.name ?? '',
    slug: site.slug ?? '',
    domain: site.domain ?? '',
    rootMode: Boolean(site.rootMode),
    title: site.title ?? '',
    description: site.description ?? '',
    logo: site.logo ?? '',
    favicon: site.favicon ?? '',
    defaultLocale: site.defaultLocale || 'en',
    localesText: parseStringList(site.locales).join(', ') || site.defaultLocale || 'en',
    active: site.active !== false,
    devMode: Boolean(site.devMode),
    theme: parseJsonMap(site.theme),
    seo: parseJsonMap(site.seoDefaults),
    serveMode: site.serveMode || 'dist',
    proxyUrl: site.proxyUrl ?? '',
  }
}

function textOf(map: Record<string, unknown>, key: string): string {
  const value = map[key]
  return value == null ? '' : String(value)
}

function colorInputValue(map: Record<string, unknown>, key: string, fallback: string): string {
  const raw = textOf(map, key).trim()
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : fallback
}

function listFromText(text: string): string[] {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function seedSummary(seed: {
  siteOptions?: boolean
  contentTypes?: number
  categories?: number
  tags?: number
  pages?: number
  posts?: number
  redirects?: number
}): string {
  return [
    seed.siteOptions ? 'site options' : '',
    seed.pages ? `${seed.pages} page${seed.pages === 1 ? '' : 's'}` : '',
    seed.posts ? `${seed.posts} post${seed.posts === 1 ? '' : 's'}` : '',
    seed.categories ? `${seed.categories} categor${seed.categories === 1 ? 'y' : 'ies'}` : '',
    seed.tags ? `${seed.tags} tag${seed.tags === 1 ? '' : 's'}` : '',
    seed.contentTypes ? `${seed.contentTypes} content type${seed.contentTypes === 1 ? '' : 's'}` : '',
    seed.redirects ? `${seed.redirects} redirect${seed.redirects === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

export default function SitesManager() {
  const [sites, setSites] = useState<SiteRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [draft, setDraft] = useState<SiteDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [editorError, setEditorError] = useState('')
  const [deletingId, setDeletingId] = useState('')
  const [distBusyId, setDistBusyId] = useState('')
  const [distError, setDistError] = useState('')
  const [distNotice, setDistNotice] = useState('')
  const [seedBusy, setSeedBusy] = useState(false)
  const [seedError, setSeedError] = useState('')
  const [seedNotice, setSeedNotice] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void gqlFetch<{ websiteSites: SiteRecord[] }>(SITES_QUERY)
      .then((data) => {
        if (!cancelled) setSites(data.websiteSites ?? [])
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadToken])

  const sortedSites = useMemo(
    () => [...sites].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    [sites],
  )

  const openNew = () => {
    setEditorError('')
    setSeedError('')
    setSeedNotice('')
    setDraft(emptyDraft())
  }

  const openEdit = (site: SiteRecord) => {
    setEditorError('')
    setSeedError('')
    setSeedNotice('')
    setDraft(draftFromSite(site))
  }

  const patchDraft = (patch: Partial<SiteDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  const patchTheme = (key: string, value: unknown) => {
    setDraft((prev) => (prev ? { ...prev, theme: { ...prev.theme, [key]: value } } : prev))
  }

  const patchSeo = (key: string, value: string) => {
    setDraft((prev) => (prev ? { ...prev, seo: { ...prev.seo, [key]: value } } : prev))
  }

  async function save() {
    if (!draft) return
    const name = draft.name.trim()
    const slug = (draft.slug.trim() || slugify(name)).trim()
    if (!name) {
      setEditorError('Name is required')
      return
    }
    if (!slug) {
      setEditorError('Slug is required')
      return
    }
    setSaving(true)
    setEditorError('')
    try {
      const variables = {
        name,
        slug,
        domain: draft.domain.trim(),
        rootMode: draft.rootMode,
        title: draft.title.trim(),
        description: draft.description.trim(),
        logo: draft.logo.trim(),
        favicon: draft.favicon.trim(),
        defaultLocale: draft.defaultLocale.trim() || 'en',
        locales: JSON.stringify(listFromText(draft.localesText).length ? listFromText(draft.localesText) : ['en']),
        active: draft.active,
        devMode: draft.devMode,
        theme: JSON.stringify(draft.theme),
        seoDefaults: JSON.stringify(draft.seo),
        serveMode: draft.serveMode === 'proxy' ? 'proxy' : 'dist',
        proxyUrl: draft.proxyUrl.trim(),
      }
      if (draft.id) {
        await gqlFetch(REVISE_SITE, { id: draft.id, ...variables })
      } else {
        const res = await gqlFetch<{ websitePostSite: SiteRecord }>(POST_SITE, variables)
        if (res.websitePostSite?.id) rememberActiveSite(res.websitePostSite.id)
      }
      setDraft(null)
      setReloadToken((n) => n + 1)
    } catch (e: unknown) {
      setEditorError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function chooseAndUploadDist(site: SiteRecord, file: File | undefined) {
    if (!file) return
    const seed = await requestConfirm({
      title: 'Seed website after upload?',
      message: `Upload “${file.name}” to ${site.name}. Seed site options (theme, SEO, locales), page definitions, posts and categories from the build's public/kaizen-seed.json? Choose “Upload only” to skip seeding.`,
      confirmLabel: 'Upload & seed',
      cancelLabel: 'Upload only',
    })
    await uploadDist(site, file, seed)
  }

  async function uploadDist(site: SiteRecord, file: File | undefined, seed = false) {
    if (!file) return
    setDistBusyId(site.id)
    setDistError('')
    setDistNotice('')
    try {
      const result = await uploadSiteDist(site.id, file, { seed })
      setSites((prev) =>
        prev.map((s) =>
          s.id === site.id
            ? { ...s, distVersion: result.version, distUploadedAt: result.uploadedAt }
            : s,
        ),
      )
      if (seed) {
        const seeded = result.seed
        if (seeded?.applied) {
          const summary = seedSummary(seeded)
          const warnings = seeded.warnings?.length ? ` (${seeded.warnings.length} warning${seeded.warnings.length === 1 ? '' : 's'})` : ''
          setDistNotice(`Build uploaded and seeded${summary ? `: ${summary}` : ''}${warnings}.`)
          setReloadToken((n) => n + 1)
        } else {
          setDistError(`Build uploaded, but seeding was skipped: ${seeded?.error || 'unknown seed error'}`)
        }
      } else {
        setDistNotice(`Build v${result.version} uploaded.`)
      }
    } catch (e: unknown) {
      setDistError(e instanceof Error ? e.message : String(e))
    } finally {
      setDistBusyId('')
    }
  }

  async function reloadSeed(siteId: string) {
    if (!siteId) return
    setSeedBusy(true)
    setSeedError('')
    setSeedNotice('')
    try {
      const response = await reloadSiteSeed(siteId)
      const seeded = response.seed
      if (!seeded?.applied) {
        throw new Error(seeded?.error || 'Seed file could not be applied')
      }
      const data = await gqlFetch<{ websiteSites: SiteRecord[] }>(SITES_QUERY)
      const nextSites = data.websiteSites ?? []
      setSites(nextSites)
      const updated = nextSites.find((item) => item.id === siteId)
      if (updated) {
        setDraft((prev) => (prev && prev.id === siteId ? draftFromSite(updated) : prev))
      }
      const summary = seedSummary(seeded)
      const warnings = seeded.warnings?.length ? ` (${seeded.warnings.length} warning${seeded.warnings.length === 1 ? '' : 's'})` : ''
      setSeedNotice(`Seed reloaded${summary ? `: ${summary}` : ''}${warnings}.`)
    } catch (e: unknown) {
      setSeedError(e instanceof Error ? e.message : String(e))
    } finally {
      setSeedBusy(false)
    }
  }

  async function removeDist(site: SiteRecord) {
    const ok = await confirmDelete(`${site.name} build`)
    if (!ok) return
    setDistBusyId(site.id)
    setDistError('')
    try {
      await deleteSiteDist(site.id)
      setSites((prev) =>
        prev.map((s) =>
          s.id === site.id ? { ...s, distVersion: 0, distUploadedAt: '' } : s,
        ),
      )
    } catch (e: unknown) {
      setDistError(e instanceof Error ? e.message : String(e))
    } finally {
      setDistBusyId('')
    }
  }

  async function remove(site: SiteRecord) {
    const ok = await confirmDelete(site.name)
    if (!ok) return
    setDeletingId(site.id)
    setError('')
    try {
      await gqlFetch(DISCARD_SITE, { id: site.id })
      setSites((prev) => prev.filter((s) => s.id !== site.id))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setDeletingId('')
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="size-5 text-[var(--kg-primary)]" />
            <h1 className="text-xl font-semibold text-[var(--kg-text)]">{t('website.ui.sites_title')}</h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-[var(--kg-text-muted)]">
            {t('website.ui.sites_subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setReloadToken((n) => n + 1)}
            title={t('website.ui.search')}
          >
            <RefreshCw className="size-4" />
          </Button>
          <Button type="button" size="sm" onClick={openNew}>
            <Plus className="size-4" />
            {t('website.ui.new_site')}
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
          {t('website.ui.error')}: {error}
        </div>
      ) : null}
      {distError ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
          {distError}
        </div>
      ) : null}
      {distNotice ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] px-3 py-2 text-sm text-[var(--kg-success)]">
          {distNotice}
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-8 text-center text-sm text-[var(--kg-text-muted)]">
          …
        </div>
      ) : sortedSites.length === 0 ? (
        <Panel>
          <PanelBody className="items-center py-12 text-center">
            <Globe className="size-8 text-[var(--kg-text-muted)]" />
            <p className="mt-2 text-sm text-[var(--kg-text-muted)]">{t('website.ui.no_sites')}</p>
            <Button type="button" size="sm" className="mt-2" onClick={openNew}>
              <Plus className="size-4" />
              {t('website.ui.new_site')}
            </Button>
          </PanelBody>
        </Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sortedSites.map((site) => (
            <Panel key={site.id} className="min-w-0">
              <PanelHeader>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Globe className="size-4 shrink-0 text-[var(--kg-text-muted)]" />
                  <h2 className="truncate text-sm font-semibold text-[var(--kg-text)]">
                    {site.title || site.name}
                  </h2>
                </div>
                <Badge variant={site.active === false ? 'muted' : 'success'}>{site.active === false ? 'inactive' : 'active'}</Badge>
              </PanelHeader>
              <PanelBody>
                <p className="text-sm text-[var(--kg-text)]">{site.name}</p>
                <div className="flex flex-wrap gap-1.5 text-xs text-[var(--kg-text-muted)]">
                  <span className="rounded bg-[var(--kg-surface-muted)] px-1.5 py-0.5 font-mono" dir="ltr">
                    {siteBaseLabel(site)}
                  </span>
                  {site.domain ? (
                    <span className="rounded bg-[var(--kg-surface-muted)] px-1.5 py-0.5 font-mono" dir="ltr">
                      {site.domain}
                    </span>
                  ) : null}
                  <span>{site.defaultLocale || 'en'}</span>
                  {site.rootMode ? (
                    <span className="rounded bg-[var(--kg-surface-muted)] px-1.5 py-0.5 font-medium">
                      root mode
                    </span>
                  ) : null}
                  {site.devMode ? (
                    <span className="rounded bg-[var(--kg-warning-bg,var(--kg-surface-muted))] px-1.5 py-0.5 font-medium text-[var(--kg-warning-text,var(--kg-text-secondary))]">
                      dev mode
                    </span>
                  ) : null}
                </div>
                {site.description ? (
                  <p className="line-clamp-2 text-xs text-[var(--kg-text-secondary)]">{site.description}</p>
                ) : null}
                {(site.serveMode === 'proxy') ? (
                  <div className="mt-1 space-y-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] p-2 text-xs text-[var(--kg-text-secondary)]">
                    <span className="font-medium">Proxy mode</span>
                    <div className="font-mono" dir="ltr">{site.proxyUrl || 'No proxy URL set'}</div>
                  </div>
                ) : (
                <div className="mt-1 space-y-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {site.distVersion && site.distVersion > 0
                        ? `Build v${site.distVersion}${site.distUploadedAt ? ` · ${formatDate(site.distUploadedAt)}` : ''}`
                        : 'No build uploaded'}
                    </span>
                    {site.distVersion && site.distVersion > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={distBusyId === site.id}
                        onClick={() => void removeDist(site)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)] ${distBusyId === site.id ? 'pointer-events-none opacity-50' : ''}`}
                    >
                      <Upload className="size-3.5" />
                      {distBusyId === site.id ? 'Uploading…' : 'Upload website dist (.zip)'}
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          event.target.value = ''
                          void chooseAndUploadDist(site, file)
                        }}
                      />
                    </label>
                  </div>
                </div>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Button asChild size="sm" variant="outline">
                    <a href={sitePath(site)} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-3.5" />
                      {t('website.ui.view_site')}
                    </a>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      rememberActiveSite(site.id)
                      navigateApp(siteContentPath(site.id))
                    }}
                  >
                    <LayoutDashboard className="size-3.5" />
                    {t('website.ui.manage_content')}
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => openEdit(site)}>
                    <Pencil className="size-3.5" />
                    {t('website.ui.edit')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={deletingId === site.id}
                    onClick={() => void remove(site)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </PanelBody>
            </Panel>
          ))}
        </div>
      )}

      <Dialog open={draft !== null} onOpenChange={(open) => (!open ? setDraft(null) : undefined)} className="max-w-2xl">
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft?.id ? t('website.ui.edit_site') : t('website.ui.new_site')}</DialogTitle>
          </DialogHeader>
          {draft ? (
            <>
              <div className="max-h-[65vh] space-y-4 overflow-auto px-5 py-4">
                {editorError ? (
                  <div className="flex items-start gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
                    <X className="mt-0.5 size-4 shrink-0" />
                    <span>{editorError}</span>
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="space-y-1 md:col-span-2">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.site_name')} *
                    </span>
                    <Input
                      value={draft.name}
                      onChange={(e) => {
                        const name = e.target.value
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                name,
                                slug:
                                  prev.id || prev.slug
                                    ? prev.slug
                                    : slugify(name),
                              }
                            : prev,
                        )
                      }}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.site_slug')} *
                    </span>
                    <Input
                      dir="ltr"
                      value={draft.slug}
                      onChange={(e) => patchDraft({ slug: slugify(e.target.value) })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.site_domain')}
                    </span>
                    <Input
                      dir="ltr"
                      placeholder="example.com"
                      value={draft.domain}
                      onChange={(e) => patchDraft({ domain: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.site_title')}
                    </span>
                    <Input value={draft.title} onChange={(e) => patchDraft({ title: e.target.value })} />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.default_locale')}
                    </span>
                    <Input
                      dir="ltr"
                      value={draft.defaultLocale}
                      onChange={(e) => patchDraft({ defaultLocale: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1 md:col-span-2">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.site_description')}
                    </span>
                    <Textarea
                      rows={2}
                      value={draft.description}
                      onChange={(e) => patchDraft({ description: e.target.value })}
                    />
                  </label>
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.logo_url')}
                    </span>
                    <MediaUploadInput
                      value={draft.logo}
                      onChange={(value) => patchDraft({ logo: value })}
                      ownerModel="site"
                      ownerRecordId={draft.id}
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.favicon_url')}
                    </span>
                    <MediaUploadInput
                      value={draft.favicon}
                      onChange={(value) => patchDraft({ favicon: value })}
                      ownerModel="site"
                      ownerRecordId={draft.id}
                      accept="image/*,.ico"
                    />
                  </div>
                  <label className="space-y-1">
                    <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                      {t('website.ui.locales')}
                    </span>
                    <Input
                      dir="ltr"
                      value={draft.localesText}
                      onChange={(e) => patchDraft({ localesText: e.target.value })}
                    />
                  </label>
                  <label className="flex items-center gap-2 self-end pb-2">
                    <input
                      type="checkbox"
                      checked={draft.active}
                      onChange={(e) => patchDraft({ active: e.target.checked })}
                    />
                    <span className="text-sm text-[var(--kg-text)]">{t('website.ui.active')}</span>
                  </label>
                </div>

                <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                    Serving
                  </p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        Serve mode
                      </span>
                      <select
                        className="kg-control h-10 w-full px-4 text-sm"
                        value={draft.serveMode}
                        onChange={(e) => patchDraft({ serveMode: e.target.value })}
                      >
                        <option value="dist">Uploaded web dist (.zip)</option>
                        <option value="proxy">Proxy an address (Next.js server, etc.)</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        Proxy target URL
                      </span>
                      <Input
                        dir="ltr"
                        placeholder="http://localhost:3000"
                        disabled={draft.serveMode !== 'proxy'}
                        value={draft.proxyUrl}
                        onChange={(e) => patchDraft({ proxyUrl: e.target.value })}
                      />
                    </label>
                  </div>
                  <label className="flex items-start gap-2.5 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-2.5">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={draft.rootMode}
                      onChange={(e) => patchDraft({ rootMode: e.target.checked })}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-[var(--kg-text)]">
                        Serve at domain root (/)
                      </span>
                      <span className="mt-0.5 block text-xs text-[var(--kg-text-muted)]">
                        Use the site&apos;s public URL at <code>https://&lt;domain&gt;/</code> instead of <code>/s/&#123;slug&#125;/</code>.
                        Build the frontend with <code>NEXT_PUBLIC_SITE_ROOT=1</code>; root-built dists also work under{' '}
                        <code>/s/&#123;slug&#125;/</code> on the platform for preview. Set the domain above for production links.
                      </span>
                    </span>
                  </label>
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    In proxy mode, /s/&#123;slug&#125;/... is reverse-proxied to this address with the path preserved. Run Next.js with basePath /s/&#123;slug&#125;. In dist mode, upload a zip above.
                  </p>
                </div>

                <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                    Seed &amp; development
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] p-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--kg-text)]">Reload seed from build</p>
                      <p className="mt-0.5 text-xs text-[var(--kg-text-muted)]">
                        Re-apply <code>public/kaizen-seed.json</code> from the uploaded dist or proxied frontend. This updates site options and seeds pages, posts, categories, tags and redirects.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!draft.id || seedBusy}
                      onClick={() => {
                        if (draft.id) void reloadSeed(draft.id)
                      }}
                    >
                      <RefreshCw className={`size-3.5 ${seedBusy ? 'animate-spin' : ''}`} />
                      {seedBusy ? 'Reloading…' : 'Reload seed'}
                    </Button>
                  </div>
                  {!draft.id ? (
                    <p className="text-xs text-[var(--kg-text-muted)]">
                      Save the site and upload a build or configure proxy mode before reloading its seed file.
                    </p>
                  ) : null}
                  <label className="flex items-start gap-2.5 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-2.5">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={draft.devMode}
                      onChange={(e) => patchDraft({ devMode: e.target.checked })}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-[var(--kg-text)]">Dev mode</span>
                      <span className="mt-0.5 block text-xs text-[var(--kg-text-muted)]">
                        Reload <code>public/kaizen-seed.json</code> automatically every time the public website loads. Great while editing the seed file in development; save the site after toggling.
                      </span>
                    </span>
                  </label>
                  {seedError ? (
                    <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-xs text-[var(--kg-danger)]">
                      {seedError}
                    </div>
                  ) : null}
                  {seedNotice ? (
                    <div className="rounded-[var(--kg-radius)] border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] px-3 py-2 text-xs text-[var(--kg-success)]">
                      {seedNotice}
                    </div>
                  ) : null}
                </div>

                <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                    {t('website.ui.theme')}
                  </p>
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    Theme tokens become CSS variables used by the website frontend and the page builder preview.
                  </p>
                  <div className="grid gap-3 md:grid-cols-2">
                    {THEME_COLOR_FIELDS.map((field) => (
                      <label key={field.key} className="space-y-1">
                        <span className="text-xs font-medium text-[var(--kg-text-secondary)]">{field.label}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label={field.label}
                            className="h-9 w-11 shrink-0 cursor-pointer rounded border border-[var(--kg-border)] bg-transparent p-1"
                            value={colorInputValue(draft.theme, field.key, '#342c18')}
                            onChange={(e) => patchTheme(field.key, e.target.value)}
                          />
                          <Input
                            dir="ltr"
                            value={textOf(draft.theme, field.key)}
                            placeholder="#000000"
                            onChange={(e) => patchTheme(field.key, e.target.value)}
                          />
                        </div>
                      </label>
                    ))}
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        {t('website.ui.font_family')}
                      </span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.theme, 'fontFamily')}
                        onChange={(e) => patchTheme('fontFamily', e.target.value)}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Display font</span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.theme, 'displayFont')}
                        onChange={(e) => patchTheme('displayFont', e.target.value)}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        {t('website.ui.border_radius')}
                      </span>
                      <Input
                        dir="ltr"
                        type="number"
                        value={textOf(draft.theme, 'borderRadius')}
                        onChange={(e) => patchTheme('borderRadius', Number(e.target.value) || 0)}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Max width</span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.theme, 'maxWidth')}
                        placeholder="76rem"
                        onChange={(e) => patchTheme('maxWidth', e.target.value)}
                      />
                    </label>
                    <label className="space-y-1 md:col-span-2">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        {t('website.ui.footer_text')}
                      </span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.theme, 'footerText')}
                        onChange={(e) => patchTheme('footerText', e.target.value)}
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                    {t('website.ui.seo_defaults')}
                  </p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        {t('website.ui.seo_title_template')}
                      </span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.seo, 'titleTemplate')}
                        onChange={(e) => patchSeo('titleTemplate', e.target.value)}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                        {t('website.ui.seo_description')}
                      </span>
                      <Input
                        dir="ltr"
                        value={textOf(draft.seo, 'description')}
                        onChange={(e) => patchSeo('description', e.target.value)}
                      />
                    </label>
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={saving} onClick={() => setDraft(null)}>
                  {t('website.ui.cancel')}
                </Button>
                <Button type="button" disabled={saving} onClick={() => void save()}>
                  <Check className="size-4" />
                  {t('website.ui.save')}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  )
}
