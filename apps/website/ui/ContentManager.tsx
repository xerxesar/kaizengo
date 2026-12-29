import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'
import {
  ExternalLink,
  EyeOff,
  FileText,
  Globe,
  LayoutDashboard,
  Layers,
  Loader2,
  Newspaper,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Tag,
  FolderOpen,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { StatCard } from '@/components/ui/stat-card'
import { confirmDelete, navigateApp, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import { ContentTypeEditor } from './ContentTypeEditor'
import { EntryEditor } from './EntryEditor'
import { PageEditor } from './PageEditor'
import { TaxonomyManager } from './TaxonomyManager'
import {
  CATEGORIES_QUERY,
  CONTENT_ENTRIES_QUERY,
  CONTENT_STATUSES,
  CONTENT_TYPES_QUERY,
  TAGS_QUERY,
  DISCARD_CONTENT_ENTRY,
  DISCARD_CONTENT_TYPE,
  DISCARD_PAGE,
  PAGES_QUERY,
  PUBLISH_CONTENT,
  SITES_PATH,
  SITES_QUERY,
  UNPUBLISH_CONTENT,
  formatDate,
  readRememberedSite,
  rememberActiveSite,
  siteBaseLabel,
  sitePath,
  statusVariant,
  type CategoryRecord,
  type ContentEntryRecord,
  type ContentTypeRecord,
  type PageRecord,
  type SiteRecord,
  type TagRecord,
} from './content-api'

type Tab = 'dashboard' | 'pages' | 'entries' | 'categories' | 'tags' | 'types'

type ContentRoute = {
  tab: Tab
  pageId: string
  entryId: string
  typeId: string
}

function parseContentRoute(pathname: string): ContentRoute {
  const clean = pathname.replace(/\/+$/, '')
  const base = '/website/content'
  let rest = ''
  if (clean.startsWith(base + '/')) rest = clean.slice(base.length + 1)
  else if (clean === base) rest = ''
  else {
    const idx = clean.indexOf(base + '/')
    rest = idx >= 0 ? clean.slice(idx + base.length + 1) : ''
  }
  const segments = rest
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg)
      } catch {
        return seg
      }
    })
  const section = segments[0] ?? ''
  const id = segments[1] ?? ''
  let tab: Tab = 'dashboard'
  if (section === 'pages') tab = 'pages'
  else if (section === 'posts') tab = 'entries'
  else if (section === 'categories') tab = 'categories'
  else if (section === 'tags') tab = 'tags'
  else if (section === 'types') tab = 'types'
  return {
    tab,
    pageId: tab === 'pages' ? id : '',
    entryId: tab === 'entries' ? id : '',
    typeId: tab === 'types' ? id : '',
  }
}

function statusLabel(status: string): string {
  const key = `website.status.${status}`
  const label = t(key)
  return label === key ? status : label
}

export default function ContentManager() {
  const [sites, setSites] = useState<SiteRecord[]>([])
  const [pages, setPages] = useState<PageRecord[]>([])
  const [entries, setEntries] = useState<ContentEntryRecord[]>([])
  const [types, setTypes] = useState<ContentTypeRecord[]>([])
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [tags, setTags] = useState<TagRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const location = useLocation()
  const route = parseContentRoute(location.pathname)
  const tab = route.tab
  const [activeSiteId, setActiveSiteId] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [busyId, setBusyId] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void Promise.all([
      gqlFetch<{ websiteSites: SiteRecord[] }>(SITES_QUERY),
      gqlFetch<{ websitePages: PageRecord[] }>(PAGES_QUERY),
      gqlFetch<{ websiteContentEntries: ContentEntryRecord[] }>(CONTENT_ENTRIES_QUERY),
      gqlFetch<{ websiteContentTypes: ContentTypeRecord[] }>(CONTENT_TYPES_QUERY),
      gqlFetch<{ websiteCategories: CategoryRecord[] }>(CATEGORIES_QUERY),
      gqlFetch<{ websiteTags: TagRecord[] }>(TAGS_QUERY),
    ])
      .then(([sitesRes, pagesRes, entriesRes, typesRes, categoriesRes, tagsRes]) => {
        if (cancelled) return
        setSites(sitesRes.websiteSites ?? [])
        setPages(pagesRes.websitePages ?? [])
        setEntries(entriesRes.websiteContentEntries ?? [])
        setTypes(typesRes.websiteContentTypes ?? [])
        setCategories(categoriesRes.websiteCategories ?? [])
        setTags(tagsRes.websiteTags ?? [])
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

  const urlSite = new URLSearchParams(location.search).get('site') ?? ''
  useEffect(() => {
    if (sites.length === 0) {
      setActiveSiteId('')
      return
    }
    if (urlSite && sites.some((s) => s.id === urlSite)) {
      setActiveSiteId(urlSite)
      return
    }
    setActiveSiteId((prev) => {
      if (prev && sites.some((s) => s.id === prev)) return prev
      const remembered = readRememberedSite()
      if (remembered && sites.some((s) => s.id === remembered)) return remembered
      return sites[0].id
    })
  }, [sites, urlSite])

  useEffect(() => {
    if (activeSiteId) rememberActiveSite(activeSiteId)
  }, [activeSiteId])

  const activeSite = useMemo(
    () => sites.find((s) => s.id === activeSiteId) ?? null,
    [sites, activeSiteId],
  )

  const sitePages = useMemo(
    () => pages.filter((p) => p.siteId === activeSiteId),
    [pages, activeSiteId],
  )
  const siteEntries = useMemo(
    () => entries.filter((e) => e.siteId === activeSiteId),
    [entries, activeSiteId],
  )
  const siteCategories = useMemo(
    () => categories.filter((c) => c.siteId === activeSiteId),
    [categories, activeSiteId],
  )
  const siteTags = useMemo(
    () => tags.filter((t) => t.siteId === activeSiteId),
    [tags, activeSiteId],
  )

  const editingPage: PageRecord | 'new' | null =
    route.pageId === 'new'
      ? 'new'
      : route.pageId
        ? (pages.find((page) => page.id === route.pageId) ?? null)
        : null
  const editingEntry: ContentEntryRecord | 'new' | null =
    route.entryId === 'new'
      ? 'new'
      : route.entryId
        ? (entries.find((entry) => entry.id === route.entryId) ?? null)
        : null
  const editingType: ContentTypeRecord | 'new' | null =
    route.typeId === 'new'
      ? 'new'
      : route.typeId
        ? (types.find((type) => type.id === route.typeId) ?? null)
        : null

  const typeTitle = (typeId: string) => {
    const found = types.find((ty) => ty.id === typeId)
    return found?.title || found?.name || typeId
  }

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sitePages.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (!q) return true
      return `${p.title ?? ''} ${p.slug ?? ''}`.toLowerCase().includes(q)
    })
  }, [sitePages, search, statusFilter])

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    return siteEntries.filter((e) => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false
      if (typeFilter !== 'all' && e.typeId !== typeFilter) return false
      if (!q) return true
      return `${e.title ?? ''} ${e.slug ?? ''}`.toLowerCase().includes(q)
    })
  }, [siteEntries, search, statusFilter, typeFilter])

  const reload = async () => {
    setReloadToken((n) => n + 1)
  }

  function contentUrl(path: string, siteId = activeSiteId): string {
    const clean = path.replace(/^\/+|\/+$/g, '')
    const base = `/app/website/content${clean ? `/${clean}` : ''}`
    const qs = siteId ? `?site=${encodeURIComponent(siteId)}` : ''
    return base + qs
  }

  function goContent(path: string, opts?: { replace?: boolean; siteId?: string }) {
    navigateApp(contentUrl(path, opts?.siteId ?? activeSiteId), Boolean(opts?.replace))
  }

  function openPage(idOrNew: string) {
    goContent(`pages/${encodeURIComponent(idOrNew)}`)
  }

  function openEntry(idOrNew: string) {
    goContent(`posts/${encodeURIComponent(idOrNew)}`)
  }

  function openType(idOrNew: string) {
    goContent(`types/${encodeURIComponent(idOrNew)}`)
  }

  function resetFilters() {
    setSearch('')
    setStatusFilter('all')
    setTypeFilter('all')
  }

  function changeSite(siteId: string) {
    setActiveSiteId(siteId)
    rememberActiveSite(siteId)
    resetFilters()
    const section = tab === 'dashboard' ? '' : tab === 'entries' ? 'posts' : tab
    goContent(section, { replace: true, siteId })
  }

  function switchTab(next: Tab) {
    const section = next === 'dashboard' ? '' : next === 'entries' ? 'posts' : next
    goContent(section)
    resetFilters()
  }

  async function publishItem(kind: 'page' | 'entry', id: string) {
    setBusyId(id)
    setActionError('')
    try {
      await gqlFetch(PUBLISH_CONTENT, { id, kind })
      await reload()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  async function unpublishItem(id: string) {
    setBusyId(id)
    setActionError('')
    try {
      await gqlFetch(UNPUBLISH_CONTENT, { id })
      await reload()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  async function removePage(page: PageRecord) {
    const ok = await confirmDelete(page.title)
    if (!ok) return
    setBusyId(page.id)
    setActionError('')
    try {
      await gqlFetch(DISCARD_PAGE, { id: page.id })
      await reload()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  async function removeEntry(entry: ContentEntryRecord) {
    const ok = await confirmDelete(entry.title)
    if (!ok) return
    setBusyId(entry.id)
    setActionError('')
    try {
      await gqlFetch(DISCARD_CONTENT_ENTRY, { id: entry.id })
      await reload()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  async function removeType(type: ContentTypeRecord) {
    const ok = await confirmDelete(type.title || type.name)
    if (!ok) return
    setBusyId(type.id)
    setActionError('')
    try {
      await gqlFetch(DISCARD_CONTENT_TYPE, { id: type.id })
      await reload()
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  const sidebarItems: Array<{ id: Tab; labelKey: string; icon: typeof LayoutDashboard; count?: number }> = [
    { id: 'dashboard', labelKey: 'website.ui.dashboard', icon: LayoutDashboard },
    { id: 'pages', labelKey: 'website.ui.pages', icon: FileText, count: sitePages.length },
    { id: 'entries', labelKey: 'website.ui.posts', icon: Newspaper, count: siteEntries.length },
    { id: 'categories', labelKey: 'website.ui.categories', icon: FolderOpen, count: siteCategories.length },
    { id: 'tags', labelKey: 'website.ui.tags', icon: Tag, count: siteTags.length },
    { id: 'types', labelKey: 'website.ui.content_types', icon: Layers, count: types.length },
  ]

  const statusOptions = (
    <>
      <option value="all">{t('website.ui.all_statuses')}</option>
      {CONTENT_STATUSES.map((status) => (
        <option key={status} value={status}>
          {statusLabel(status)}
        </option>
      ))}
    </>
  )

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="size-5 text-[var(--kg-primary)]" />
            <h1 className="text-xl font-semibold text-[var(--kg-text)]">{t('website.ui.content_title')}</h1>
          </div>
          <p className="mt-1 text-sm text-[var(--kg-text-muted)]">
            {activeSite ? `${activeSite.title || activeSite.name} · ${siteBaseLabel(activeSite)}` : t('website.ui.no_sites_content')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sites.length > 0 ? (
            <label className="flex items-center gap-2 text-xs text-[var(--kg-text-muted)]">
              <Globe className="size-4" />
              <select
                className="kg-control h-8 px-2 text-sm"
                value={activeSiteId}
                onChange={(e) => changeSite(e.target.value)}
                aria-label={t('website.ui.select_site')}
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.title || site.name} ({site.slug})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {activeSite ? (
            <Button asChild size="sm" variant="outline">
              <a href={sitePath(activeSite)} target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" />
                {t('website.ui.view_site')}
              </a>
            </Button>
          ) : null}
          <Button type="button" size="sm" variant="outline" onClick={() => navigateApp(SITES_PATH)}>
            <Settings className="size-4" />
            {t('website.ui.manage_sites')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setReloadToken((n) => n + 1)}>
            <RefreshCw className="size-4" />
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
          {t('website.ui.error')}: {error}
        </div>
      ) : null}
      {actionError ? (
        <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
          {actionError}
        </div>
      ) : null}

      {!activeSite && !loading ? (
        <Panel>
          <PanelBody className="items-center py-12 text-center">
            <Globe className="size-8 text-[var(--kg-text-muted)]" />
            <p className="mt-2 text-sm text-[var(--kg-text-muted)]">{t('website.ui.no_sites_content')}</p>
            <Button type="button" size="sm" className="mt-2" onClick={() => navigateApp(SITES_PATH)}>
              {t('website.ui.manage_sites')}
            </Button>
          </PanelBody>
        </Panel>
      ) : (
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row">
          <aside className="w-full shrink-0 lg:w-48">
            <Panel>
              <PanelBody className="gap-1 p-2">
                {sidebarItems.map((item) => {
                  const Icon = item.icon
                  const active = tab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`flex w-full items-center justify-between gap-2 rounded-[var(--kg-radius)] px-2.5 py-2 text-left text-sm transition ${
                        active
                          ? 'bg-[var(--kg-primary-subtle)] font-semibold text-[var(--kg-primary)]'
                          : 'text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]'
                      }`}
                      onClick={() => switchTab(item.id)}
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="size-4" />
                        {t(item.labelKey)}
                      </span>
                      {item.count !== undefined ? (
                        <span className="text-xs tabular-nums text-[var(--kg-text-muted)]">{item.count}</span>
                      ) : null}
                    </button>
                  )
                })}
              </PanelBody>
            </Panel>
          </aside>

          <div className="min-w-0 flex-1">
            {tab === 'dashboard' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-[var(--kg-text)]">
                    {t('website.ui.dashboard')}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        resetFilters()
                        openPage('new')
                      }}
                    >
                      <Plus className="size-4" />
                      {t('website.ui.new_page')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        resetFilters()
                        openEntry('new')
                      }}
                    >
                      <Newspaper className="size-4" />
                      {t('website.ui.new_entry')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        resetFilters()
                        openType('new')
                      }}
                    >
                      <Layers className="size-4" />
                      {t('website.ui.new_type')}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  <StatCard label={t('website.ui.total_pages')} value={sitePages.length} accent="start-primary" />
                  <StatCard
                    label={t('website.ui.published')}
                    value={sitePages.filter((p) => p.status === 'published').length}
                  />
                  <StatCard
                    label={t('website.ui.drafts')}
                    value={sitePages.filter((p) => p.status === 'draft').length}
                  />
                  <StatCard label={t('website.ui.total_entries')} value={siteEntries.length} />
                  <StatCard label={t('website.ui.total_types')} value={types.length} />
                </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  <Panel>
                    <PanelHeader>
                      <FileText className="size-4 text-[var(--kg-text-muted)]" />
                      <h3 className="text-sm font-semibold text-[var(--kg-text)]">
                        {t('website.ui.recent_pages')}
                      </h3>
                    </PanelHeader>
                    <PanelBody>
                      {sitePages.length === 0 ? (
                        <p className="text-sm text-[var(--kg-text-muted)]">{t('website.ui.no_pages')}</p>
                      ) : (
                        sitePages.slice(0, 5).map((page) => (
                          <button
                            key={page.id}
                            type="button"
                            className="flex w-full items-center justify-between gap-2 rounded-[var(--kg-radius)] px-2 py-2 text-left text-sm hover:bg-[var(--kg-surface-hover)]"
                            onClick={() => openPage(page.id)}
                          >
                            <span className="min-w-0 truncate">
                              <span className="font-medium text-[var(--kg-text)]">{page.title}</span>
                              <span className="ml-2 font-mono text-xs text-[var(--kg-text-muted)]" dir="ltr">
                                /{page.slug}
                              </span>
                            </span>
                            <Badge variant={statusVariant(page.status)}>{statusLabel(page.status)}</Badge>
                          </button>
                        ))
                      )}
                    </PanelBody>
                  </Panel>

                  <Panel>
                    <PanelHeader>
                      <Newspaper className="size-4 text-[var(--kg-text-muted)]" />
                      <h3 className="text-sm font-semibold text-[var(--kg-text)]">
                        {t('website.ui.recent_entries')}
                      </h3>
                    </PanelHeader>
                    <PanelBody>
                      {siteEntries.length === 0 ? (
                        <p className="text-sm text-[var(--kg-text-muted)]">{t('website.ui.no_entries')}</p>
                      ) : (
                        siteEntries.slice(0, 5).map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            className="flex w-full items-center justify-between gap-2 rounded-[var(--kg-radius)] px-2 py-2 text-left text-sm hover:bg-[var(--kg-surface-hover)]"
                            onClick={() => openEntry(entry.id)}
                          >
                            <span className="min-w-0 truncate">
                              <span className="font-medium text-[var(--kg-text)]">{entry.title}</span>
                              <span className="ml-2 font-mono text-xs text-[var(--kg-text-muted)]" dir="ltr">
                                /{entry.slug}
                              </span>
                            </span>
                            <Badge variant={statusVariant(entry.status)}>{statusLabel(entry.status)}</Badge>
                          </button>
                        ))
                      )}
                    </PanelBody>
                  </Panel>
                </div>
              </div>
            ) : null}

            {tab === 'pages' ? (
              editingPage ? (
                <PageEditor
                  key={editingPage === 'new' ? 'new-page' : editingPage.id}
                  site={activeSite as SiteRecord}
                  page={editingPage === 'new' ? null : editingPage}
                  translations={
                    editingPage === 'new'
                      ? []
                      : sitePages.filter(
                          (p) =>
                            (p.translationId || p.id) ===
                            (editingPage.translationId || editingPage.id),
                        )
                  }
                  onOpenRecord={(targetId) => openPage(targetId)}
                  onChanged={reload}
                  onRecordId={(newId) => goContent(`pages/${encodeURIComponent(newId)}`, { replace: true })}
                  onBack={() => goContent('pages')}
                />
              ) : (
                <Panel>
                  <PanelHeader>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[var(--kg-text)]">
                        {t('website.ui.pages')}
                      </h2>
                      <div className="relative">
                        <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--kg-text-muted)]" />
                        <Input
                          className="h-8 w-44 ps-7 text-xs"
                          placeholder={t('website.ui.search')}
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </div>
                      <select
                        className="kg-control h-8 px-2 text-xs"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        {statusOptions}
                      </select>
                    </div>
                    <Button type="button" size="sm" onClick={() => openPage('new')}>
                      <Plus className="size-4" />
                      {t('website.ui.new_page')}
                    </Button>
                  </PanelHeader>
                  <PanelBody className="p-0">
                    {loading ? (
                      <div className="flex items-center gap-2 p-4 text-sm text-[var(--kg-text-muted)]">
                        <Loader2 className="size-4 animate-spin" />
                      </div>
                    ) : filteredPages.length === 0 ? (
                      <p className="p-6 text-center text-sm text-[var(--kg-text-muted)]">
                        {t('website.ui.no_pages')}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] text-xs text-[var(--kg-text-secondary)]">
                            <tr>
                              <th className="px-3 py-2 font-medium">{t('website.ui.title')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.status')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.locale')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.updated')}</th>
                              <th className="px-3 py-2 text-end font-medium">{t('website.ui.actions')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredPages.map((page) => (
                              <tr key={page.id} className="border-b border-[var(--kg-border-subtle)] last:border-0">
                                <td className="px-3 py-2">
                                  <button
                                    type="button"
                                    className="text-left font-medium text-[var(--kg-text)] hover:text-[var(--kg-primary)]"
                                    onClick={() => openPage(page.id)}
                                  >
                                    {page.title}
                                  </button>
                                  <div className="font-mono text-xs text-[var(--kg-text-muted)]" dir="ltr">
                                    /{page.slug}
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <Badge variant={statusVariant(page.status)}>{statusLabel(page.status)}</Badge>
                                </td>
                                <td className="px-3 py-2 text-xs text-[var(--kg-text-secondary)]" dir="ltr">
                                  {page.locale || 'en'}
                                </td>
                                <td className="px-3 py-2 text-xs text-[var(--kg-text-muted)]">
                                  {formatDate(page.updatedAt, page.locale || 'en')}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-wrap items-center justify-end gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.edit')}
                                      onClick={() => openPage(page.id)}
                                    >
                                      <Pencil className="size-3.5" />
                                    </Button>
                                    {page.status === 'published' ? (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        title={t('website.ui.unpublish')}
                                        disabled={busyId === page.id}
                                        onClick={() => void unpublishItem(page.id)}
                                      >
                                        <EyeOff className="size-3.5" />
                                      </Button>
                                    ) : (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        title={t('website.ui.publish')}
                                        disabled={busyId === page.id}
                                        onClick={() => void publishItem('page', page.id)}
                                      >
                                        <Rocket className="size-3.5" />
                                      </Button>
                                    )}
                                    <Button asChild size="sm" variant="ghost">
                                      <a
                                        href={sitePath(activeSite as SiteRecord, page.slug)}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={t('website.ui.preview')}
                                      >
                                        <ExternalLink className="size-3.5" />
                                      </a>
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.delete')}
                                      disabled={busyId === page.id}
                                      onClick={() => void removePage(page)}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </PanelBody>
                </Panel>
              )
            ) : null}

            {tab === 'entries' ? (
              editingEntry ? (
                <EntryEditor
                  key={editingEntry === 'new' ? 'new-entry' : editingEntry.id}
                  site={activeSite as SiteRecord}
                  entry={editingEntry === 'new' ? null : editingEntry}
                  types={types}
                  categories={siteCategories}
                  tags={siteTags}
                  translations={
                    editingEntry === 'new'
                      ? []
                      : siteEntries.filter(
                          (e) =>
                            (e.translationId || e.id) ===
                            (editingEntry.translationId || editingEntry.id),
                        )
                  }
                  onOpenRecord={(targetId) => openEntry(targetId)}
                  onChanged={reload}
                  onRecordId={(newId) => goContent(`posts/${encodeURIComponent(newId)}`, { replace: true })}
                  onBack={() => goContent('posts')}
                />
              ) : (
                <Panel>
                  <PanelHeader>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-[var(--kg-text)]">
                        {t('website.ui.posts')}
                      </h2>
                      <div className="relative">
                        <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--kg-text-muted)]" />
                        <Input
                          className="h-8 w-44 ps-7 text-xs"
                          placeholder={t('website.ui.search')}
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                        />
                      </div>
                      <select
                        className="kg-control h-8 px-2 text-xs"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                      >
                        {statusOptions}
                      </select>
                      <select
                        className="kg-control h-8 px-2 text-xs"
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value)}
                      >
                        <option value="all">{t('website.ui.all_types')}</option>
                        {types.map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.title || type.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!activeSite}
                      onClick={() => openEntry('new')}
                    >
                      <Plus className="size-4" />
                      {t('website.ui.new_entry')}
                    </Button>
                  </PanelHeader>
                  <PanelBody className="p-0">
                    {loading ? (
                      <div className="flex items-center gap-2 p-4 text-sm text-[var(--kg-text-muted)]">
                        <Loader2 className="size-4 animate-spin" />
                      </div>
                    ) : filteredEntries.length === 0 ? (
                      <p className="p-6 text-center text-sm text-[var(--kg-text-muted)]">
                        {t('website.ui.no_entries')}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] text-xs text-[var(--kg-text-secondary)]">
                            <tr>
                              <th className="px-3 py-2 font-medium">{t('website.ui.title')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.content_type')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.status')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.locale')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.updated')}</th>
                              <th className="px-3 py-2 text-end font-medium">{t('website.ui.actions')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredEntries.map((entry) => (
                              <tr key={entry.id} className="border-b border-[var(--kg-border-subtle)] last:border-0">
                                <td className="px-3 py-2">
                                  <button
                                    type="button"
                                    className="text-left font-medium text-[var(--kg-text)] hover:text-[var(--kg-primary)]"
                                    onClick={() => openEntry(entry.id)}
                                  >
                                    {entry.title}
                                  </button>
                                  <div className="font-mono text-xs text-[var(--kg-text-muted)]" dir="ltr">
                                    /{entry.slug}
                                  </div>
                                </td>
                                <td className="px-3 py-2 text-xs text-[var(--kg-text-secondary)]">
                                  {typeTitle(entry.typeId)}
                                </td>
                                <td className="px-3 py-2">
                                  <Badge variant={statusVariant(entry.status)}>
                                    {statusLabel(entry.status)}
                                  </Badge>
                                </td>
                                <td className="px-3 py-2 text-xs text-[var(--kg-text-secondary)]" dir="ltr">
                                  {entry.locale || 'en'}
                                </td>
                                <td className="px-3 py-2 text-xs text-[var(--kg-text-muted)]">
                                  {formatDate(entry.updatedAt, entry.locale || 'en')}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-wrap items-center justify-end gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.edit')}
                                      onClick={() => openEntry(entry.id)}
                                    >
                                      <Pencil className="size-3.5" />
                                    </Button>
                                    {entry.status === 'published' ? (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        title={t('website.ui.unpublish')}
                                        disabled={busyId === entry.id}
                                        onClick={() => void unpublishItem(entry.id)}
                                      >
                                        <EyeOff className="size-3.5" />
                                      </Button>
                                    ) : (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        title={t('website.ui.publish')}
                                        disabled={busyId === entry.id}
                                        onClick={() => void publishItem('entry', entry.id)}
                                      >
                                        <Rocket className="size-3.5" />
                                      </Button>
                                    )}
                                    <Button asChild size="sm" variant="ghost">
                                      <a
                                        href={sitePath(activeSite as SiteRecord, entry.slug)}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={t('website.ui.preview')}
                                      >
                                        <ExternalLink className="size-3.5" />
                                      </a>
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.delete')}
                                      disabled={busyId === entry.id}
                                      onClick={() => void removeEntry(entry)}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </PanelBody>
                </Panel>
              )
            ) : null}

            {tab === 'categories' && activeSite ? (
              <TaxonomyManager
                key={`categories-${activeSite.id}`}
                kind="category"
                site={activeSite}
                items={siteCategories}
                onChanged={reload}
              />
            ) : null}

            {tab === 'tags' && activeSite ? (
              <TaxonomyManager
                key={`tags-${activeSite.id}`}
                kind="tag"
                site={activeSite}
                items={siteTags}
                onChanged={reload}
              />
            ) : null}

            {tab === 'types' ? (
              editingType !== null ? (
                <ContentTypeEditor
                  key={editingType === 'new' ? 'new-type' : editingType.id}
                  contentType={editingType === 'new' ? null : editingType}
                  onChanged={reload}
                  onRecordId={(newId) => goContent(`types/${encodeURIComponent(newId)}`, { replace: true })}
                  onBack={() => goContent('types')}
                />
              ) : (
                <Panel>
                  <PanelHeader>
                    <h2 className="flex-1 text-sm font-semibold text-[var(--kg-text)]">
                      {t('website.ui.content_types')}
                    </h2>
                    <Button type="button" size="sm" onClick={() => openType('new')}>
                      <Plus className="size-4" />
                      {t('website.ui.new_type')}
                    </Button>
                  </PanelHeader>
                  <PanelBody className="p-0">
                    {types.length === 0 ? (
                      <p className="p-6 text-center text-sm text-[var(--kg-text-muted)]">
                        {t('website.ui.no_types')}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] text-xs text-[var(--kg-text-secondary)]">
                            <tr>
                              <th className="px-3 py-2 font-medium">{t('website.ui.type_title')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.type_name')}</th>
                              <th className="px-3 py-2 font-medium">{t('website.ui.active')}</th>
                              <th className="px-3 py-2 text-end font-medium">{t('website.ui.actions')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {types.map((type) => (
                              <tr key={type.id} className="border-b border-[var(--kg-border-subtle)] last:border-0">
                                <td className="px-3 py-2 font-medium text-[var(--kg-text)]">
                                  {type.title}
                                  {type.description ? (
                                    <div className="text-xs font-normal text-[var(--kg-text-muted)]">
                                      {type.description}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2 font-mono text-xs text-[var(--kg-text-secondary)]" dir="ltr">
                                  {type.name}
                                </td>
                                <td className="px-3 py-2">
                                  <Badge variant={type.active === false ? 'muted' : 'success'}>
                                    {type.active === false ? 'inactive' : 'active'}
                                  </Badge>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex items-center justify-end gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.edit')}
                                      onClick={() => openType(type.id)}
                                    >
                                      <Pencil className="size-3.5" />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      title={t('website.ui.delete')}
                                      disabled={busyId === type.id}
                                      onClick={() => void removeType(type)}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </PanelBody>
                </Panel>
              )
            ) : null}
          </div>
        </div>
      )}
    </main>
  )
}
