import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, ExternalLink, Languages, Loader2, Plus, Rocket, Save, Trash2, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { confirmDelete, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import {
  DISCARD_PAGE,
  POST_PAGE,
  PUBLISH_CONTENT,
  REVISE_PAGE,
  UNPUBLISH_CONTENT,
  TRANSLATE_PAGE,
  formatDate,
  parseJsonMap,
  parseStringList,
  sitePath,
  slugify,
  statusVariant,
  type PageRecord,
  type SiteRecord,
} from './content-api'


type Props = {
  site: SiteRecord
  page: PageRecord | null
  translations?: PageRecord[]
  onOpenRecord?: (id: string) => void
  onChanged: () => void | Promise<void>
  onRecordId?: (id: string) => void
  onBack: () => void
}

export function PageEditor({ site, page, translations = [], onOpenRecord, onChanged, onRecordId, onBack }: Props) {
  const [id, setId] = useState(page?.id ?? '')
  const [title, setTitle] = useState(page?.title ?? '')
  const [slug, setSlug] = useState(page?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(Boolean(page?.slug))
  const [locale, setLocale] = useState(page?.locale ?? site.defaultLocale ?? 'en')
  const [excerpt, setExcerpt] = useState(page?.excerpt ?? '')
  const [status, setStatus] = useState(page?.status ?? 'draft')
  const [publishedAt, setPublishedAt] = useState(page?.publishedAt ?? '')
  const [showInNav, setShowInNav] = useState(page?.showInNav !== false)
  const [ssr, setSsr] = useState(Boolean(page?.ssr))
  const [sortOrder, setSortOrder] = useState(Number(page?.sortOrder ?? 0) || 0)
  const [authorName, setAuthorName] = useState(page?.authorName ?? '')
  const [authorIdState, setAuthorIdState] = useState(page?.author ?? page?.authorId ?? '')
  const [translateLocale, setTranslateLocale] = useState('')
  const [translating, setTranslating] = useState(false)
  const seoExtra = useMemo<Record<string, unknown>>(() => parseJsonMap(page?.seo), [page?.seo])
  const initialSeo = seoExtra
  const [seoTitle, setSeoTitle] = useState(String(initialSeo.title ?? ''))
  const [seoDescription, setSeoDescription] = useState(String(initialSeo.description ?? ''))
  const [saving, setSaving] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setError('')
    setNotice('')
  }, [id])

  const finalSlug = (slug.trim() || slugify(title)).trim()

  async function save(): Promise<string> {
    const cleanTitle = title.trim()
    const cleanSlug = finalSlug
    if (!cleanTitle) {
      setError('Title is required')
      return ''
    }
    if (!cleanSlug) {
      setError('Slug is required')
      return ''
    }
    const wasNew = !id
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const seo = {
        ...seoExtra,
        title: seoTitle,
        description: seoDescription,
      }
      const variables = {
        siteId: site.id,
        title: cleanTitle,
        slug: cleanSlug,
        locale: locale.trim() || 'en',
        excerpt,
        seo: JSON.stringify(seo),
        showInNav,
        sortOrder,
        ssr,
      }
      let rec: PageRecord
      if (id) {
        const res = await gqlFetch<{ websiteRevisePage: PageRecord }>(REVISE_PAGE, { id, ...variables })
        rec = res.websiteRevisePage
      } else {
        const res = await gqlFetch<{ websitePostPage: PageRecord }>(POST_PAGE, {
          ...variables,
          status: 'draft',
        })
        rec = res.websitePostPage
      }
      if (rec?.id) {
        setId(rec.id)
        setSlug(rec.slug ?? cleanSlug)
        setSlugTouched(true)
        setStatus(rec.status ?? status)
        setPublishedAt(rec.publishedAt ?? '')
        setAuthorName(rec.authorName ?? authorName)
        setAuthorIdState(rec.author ?? rec.authorId ?? authorIdState)
        setSsr(Boolean(rec.ssr))
        if (wasNew) onRecordId?.(rec.id)
      }
      const targetId = rec?.id ?? id
      const updatedStatus = rec?.status ?? status
      if (targetId && updatedStatus === 'published') {
        // Keep the public API snapshot in sync when editing a live page/post.
        await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'page' })
        setStatus('published')
      }
      setNotice(t('website.ui.saved'))
      await onChanged()
      return targetId
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
      return ''
    } finally {
      setSaving(false)
    }
  }

  const siteLocales = parseStringList(site.locales)
  if (siteLocales.length === 0 && site.defaultLocale) siteLocales.push(site.defaultLocale)
  const existingLocales = new Set(translations.map((t) => (t.locale || 'en').toLowerCase()))
  const missingLocales = siteLocales.filter((loc) => !existingLocales.has(loc.toLowerCase()))
  const chosenTranslateLocale = translateLocale || missingLocales[0] || ''

  async function createTranslation() {
    if (!id || !chosenTranslateLocale) return
    setTranslating(true)
    setError('')
    try {
      const res = await gqlFetch<{ websiteTranslatePage: PageRecord }>(TRANSLATE_PAGE, {
        id,
        locale: chosenTranslateLocale,
      })
      const created = res.websiteTranslatePage
      await onChanged()
      if (created?.id) onOpenRecord?.(created.id)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setTranslating(false)
    }
  }

  async function saveAndPublish() {
    const wasPublished = status === 'published'
    const targetId = await save()
    if (!targetId) return
    if (wasPublished) return // save() already refreshed the published snapshot
    setBusyAction('publish')
    setError('')
    try {
      await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'page' })
      setStatus('published')
      setPublishedAt(new Date().toISOString())
      setNotice(t('website.ui.published_toast'))
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction('')
    }
  }

  async function publish() {
    let targetId = id
    if (!targetId) {
      targetId = await save()
      if (!targetId) return
    }
    setBusyAction('publish')
    setError('')
    try {
      await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'page' })
      setStatus('published')
      setNotice(t('website.ui.published_toast'))
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction('')
    }
  }

  async function unpublish() {
    if (!id) return
    setBusyAction('unpublish')
    setError('')
    try {
      await gqlFetch(UNPUBLISH_CONTENT, { id })
      setStatus('draft')
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction('')
    }
  }

  async function remove() {
    if (!id) return
    const ok = await confirmDelete(title || slug)
    if (!ok) return
    setBusyAction('delete')
    setError('')
    try {
      await gqlFetch(DISCARD_PAGE, { id })
      await onChanged()
      onBack()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction('')
    }
  }

  const previewHref = sitePath(site, finalSlug || 'home')
  const builderHref = id
    ? `/s/${encodeURIComponent(site.slug)}/edit/?page=${encodeURIComponent(id)}`
    : ''

  return (
    <Panel>
      <PanelHeader>
        <Button type="button" size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" />
          {t('website.ui.back')}
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-[var(--kg-text)]">
            {id ? title || page?.title || 'Page' : t('website.ui.new_page')}
          </h2>
          <Badge variant={statusVariant(status)}>
            {t(`website.status.${status}`) === `website.status.${status}` ? status : t(`website.status.${status}`)}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {id && finalSlug ? (
            <Button asChild size="sm" variant="outline">
              <a href={previewHref} target="_blank" rel="noreferrer">
                <ExternalLink className="size-3.5" />
                {t('website.ui.preview')}
              </a>
            </Button>
          ) : null}
          {status === 'published' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(busyAction) || !id}
              onClick={() => void unpublish()}
            >
              {t('website.ui.unpublish')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={saving || Boolean(busyAction)}
            onClick={() => void saveAndPublish()}
          >
            {saving || busyAction === 'publish' ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : status === 'published' ? (
              <Save className="size-3.5" />
            ) : (
              <Rocket className="size-3.5" />
            )}
            {status === 'published' ? t('website.ui.save_page') : t('website.ui.publish')}
          </Button>
          {id ? (
            <Button
              type="button"
              size="sm"
              variant="danger-soft"
              disabled={Boolean(busyAction)}
              onClick={() => void remove()}
            >
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </PanelHeader>
      <PanelBody className="gap-4">
        {error ? (
          <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="flex items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] px-3 py-2 text-sm text-[var(--kg-success)]">
            <Check className="size-4" />
            {notice}
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-4">
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                {t('website.ui.title')}
              </span>
              <Input
                value={title}
                placeholder="Page title"
                onChange={(e) => {
                  const next = e.target.value
                  setTitle(next)
                  if (!id && !slugTouched) setSlug(slugify(next))
                }}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                {t('website.ui.excerpt')}
              </span>
              <Textarea rows={2} value={excerpt ?? ''} onChange={(e) => setExcerpt(e.target.value)} />
            </div>
            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                {t('website.ui.layout')}
              </span>
              {id ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
                    <div>
                      <p className="text-sm font-medium text-[var(--kg-text)]">
                        Edit this page in your website builder
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--kg-text-muted)]">
                        The site frontend renders the Puck editor with its own custom components.
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline">
                      <a href={builderHref} target="_blank" rel="noreferrer">
                        <ExternalLink className="size-3.5" />
                        Open page builder
                      </a>
                    </Button>
                  </div>
                  {/*<iframe
                    src={builderHref}
                    title="Page builder"
                    className="h-[72vh] min-h-[28rem] w-full rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-white"
                  />*/}
                </>
              ) : (
                <p className="rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface-muted)] p-4 text-sm text-[var(--kg-text-muted)]">
                  Save this page first, then open it in your site&apos;s page builder to edit its layout.
                </p>
              )}
            </div>
          </div>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                {t('website.ui.status')}
              </p>
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                    {t('website.ui.slug')}
                  </span>
                  <Input
                    dir="ltr"
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true)
                      setSlug(slugify(e.target.value))
                    }}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                    {t('website.ui.locale')}
                  </span>
                  <select
                    className="kg-control h-10 w-full px-4 text-sm"
                    value={locale ?? ''}
                    onChange={(e) => setLocale(e.target.value)}
                  >
                    {Array.from(
                      new Set([
                        ...parseStringList(site.locales),
                        ...(site.defaultLocale ? [site.defaultLocale] : []),
                        ...(locale ? [locale] : ['en']),
                      ]),
                    ).map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                    Author
                  </span>
                  <div className="flex h-10 items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-field)] px-3 text-sm text-[var(--kg-text-secondary)]">
                    <User className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {authorName || (authorIdState ? `User ${authorIdState.slice(0, 8)}` : 'Assigned automatically on save')}
                    </span>
                  </div>
                </div>
                <div className="space-y-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
                  <div className="flex items-center gap-1.5">
                    <Languages className="size-3.5 text-[var(--kg-text-muted)]" />
                    <span className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                      Translations
                    </span>
                  </div>
                  {translations.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {translations.map((item) => (
                        <Button
                          key={item.id}
                          type="button"
                          size="sm"
                          variant={item.id === id ? 'primary' : 'outline'}
                          disabled={item.id === id}
                          onClick={() => onOpenRecord?.(item.id)}
                        >
                          {(item.locale || 'en').toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--kg-text-muted)]">No other translations yet.</p>
                  )}
                  {id && missingLocales.length > 0 ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        className="kg-control h-8 min-w-0 flex-1 px-2 text-xs"
                        value={chosenTranslateLocale}
                        onChange={(e) => setTranslateLocale(e.target.value)}
                      >
                        {missingLocales.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={translating}
                        onClick={() => void createTranslation()}
                      >
                        {translating ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                        Add
                      </Button>
                    </div>
                  ) : null}
                  {!id ? (
                    <p className="text-xs text-[var(--kg-text-muted)]">Save the record first to add translations.</p>
                  ) : null}
                </div>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                    Sort order
                  </span>
                  <Input
                    dir="ltr"
                    type="number"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showInNav}
                    onChange={(e) => setShowInNav(e.target.checked)}
                  />
                  <span className="text-sm text-[var(--kg-text)]">Show in navigation</span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={ssr}
                    onChange={(e) => setSsr(e.target.checked)}
                  />
                  <span className="text-sm text-[var(--kg-text)]">
                    Server-side render (SSR)
                    <span className="mt-0.5 block text-xs text-[var(--kg-text-muted)]">
                      When the Next.js frontend runs as a Node server, render this page's Puck layout on the server. Static dist uploads still render client-side.
                    </span>
                  </span>
                </label>
                {publishedAt ? (
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {t('website.ui.published_at')}: {formatDate(publishedAt, locale ?? 'en')}
                  </p>
                ) : null}
                <p className="text-xs text-[var(--kg-text-muted)]">
                  {site.slug && finalSlug ? sitePath(site, finalSlug) : ''}
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                {t('website.ui.seo')}
              </p>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.seo_title')}
                </span>
                <Input dir="ltr" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.seo_description')}
                </span>
                <Textarea
                  rows={3}
                  dir="ltr"
                  value={seoDescription}
                  onChange={(e) => setSeoDescription(e.target.value)}
                />
              </label>
            </div>
          </aside>
        </div>
      </PanelBody>
    </Panel>
  )
}
