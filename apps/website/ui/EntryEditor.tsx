import { useState } from 'react'
import { ArrowLeft, Check, ExternalLink, Languages, Loader2, Plus, Rocket, Save, Trash2, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { confirmDelete, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import { MediaUploadInput } from './MediaUploadInput'
import {
  DISCARD_CONTENT_ENTRY,
  POST_CONTENT_ENTRY,
  PUBLISH_CONTENT,
  REVISE_CONTENT_ENTRY,
  UNPUBLISH_CONTENT,
  TRANSLATE_CONTENT_ENTRY,
  formatDate,
  parseJsonMap,
  parseStringList,
  sitePath,
  slugify,
  statusVariant,
  type CategoryRecord,
  type ContentEntryRecord,
  type ContentTypeRecord,
  type SiteRecord,
  type TagRecord,
} from './content-api'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function tiptapNodeToHtml(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return ''
  const node = raw as Record<string, unknown>
  const type = String(node.type ?? '')
  const children = Array.isArray(node.content) ? node.content.map(tiptapNodeToHtml).join('') : ''
  if (type === 'text') return escapeHtml(String(node.text ?? ''))
  if (type === 'hardBreak') return '<br>'
  if (type === 'paragraph') return `<p>${children}</p>`
  if (type === 'heading') {
    const attrs = parseJsonMap(node.attrs)
    const level = Number(attrs.level) >= 1 && Number(attrs.level) <= 6 ? Number(attrs.level) : 2
    return `<h${level}>${children}</h${level}>`
  }
  if (type === 'bulletList') return `<ul>${children}</ul>`
  if (type === 'orderedList') return `<ol>${children}</ol>`
  if (type === 'listItem') return `<li>${children}</li>`
  if (type === 'blockquote') return `<blockquote>${children}</blockquote>`
  if (type === 'codeBlock') return `<pre><code>${children}</code></pre>`
  if (type === 'bold' || type === 'strong') return `<strong>${children}</strong>`
  if (type === 'italic' || type === 'em') return `<em>${children}</em>`
  if (type === 'link') {
    const attrs = parseJsonMap(node.attrs)
    return `<a href="${escapeHtml(String(attrs.href ?? ''))}">${children}</a>`
  }
  return children
}

function bodyHtmlFromData(raw: unknown): string {
  const data = parseJsonMap(raw)
  const body = data.body
  if (typeof body === 'string') return body
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const m = body as Record<string, unknown>
    if (typeof m.html === 'string') return m.html
    if (String(m.type ?? '') === 'doc') {
      const content = Array.isArray(m.content) ? m.content : []
      return content.map(tiptapNodeToHtml).join('')
    }
  }
  return ''
}

type Props = {
  site: SiteRecord
  entry: ContentEntryRecord | null
  types: ContentTypeRecord[]
  categories: CategoryRecord[]
  tags: TagRecord[]
  translations?: ContentEntryRecord[]
  onOpenRecord?: (id: string) => void
  onChanged: () => void | Promise<void>
  onRecordId?: (id: string) => void
  onBack: () => void
}

export function EntryEditor({ site, entry, types, categories, tags, translations = [], onOpenRecord, onChanged, onRecordId, onBack }: Props) {
  const [id, setId] = useState(entry?.id ?? '')
  const [title, setTitle] = useState(entry?.title ?? '')
  const [slug, setSlug] = useState(entry?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(Boolean(entry?.slug))
  const [locale, setLocale] = useState(entry?.locale ?? site.defaultLocale ?? 'en')
  const [typeId, setTypeId] = useState(entry?.typeId ?? types[0]?.id ?? '')
  const [excerpt, setExcerpt] = useState(entry?.excerpt ?? '')
  const [bodyHtml, setBodyHtml] = useState(() => bodyHtmlFromData(entry?.data))
  const [status, setStatus] = useState(entry?.status ?? 'draft')
  const [publishedAt, setPublishedAt] = useState(entry?.publishedAt ?? '')
  const [categoryIds, setCategoryIds] = useState<string[]>(entry?.categoryIds ?? [])
  const [tagIds, setTagIds] = useState<string[]>(entry?.tagIds ?? [])
  const [featured, setFeatured] = useState(Boolean(entry?.featured))
  const [coverImage, setCoverImage] = useState(entry?.coverImage ?? '')
  const [authorName, setAuthorName] = useState(entry?.authorName ?? '')
  const [authorIdState, setAuthorIdState] = useState(entry?.author ?? entry?.authorId ?? '')
  const [translateLocale, setTranslateLocale] = useState('')
  const [translating, setTranslating] = useState(false)
  const initialSeo = parseJsonMap(entry?.seo)
  const [seoTitle, setSeoTitle] = useState(String(initialSeo.title ?? ''))
  const [seoDescription, setSeoDescription] = useState(String(initialSeo.description ?? ''))
  const [saving, setSaving] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const finalSlug = (slug.trim() || slugify(title)).trim()
  const activeTypes = types.filter((type) => type.active !== false)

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
    if (!typeId) {
      setError('Content type is required')
      return ''
    }
    const wasNew = !id
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const data = { ...parseJsonMap(entry?.data), body: { html: bodyHtml } }
      const seo = { ...parseJsonMap(entry?.seo), title: seoTitle, description: seoDescription }
      const variables = {
        siteId: site.id,
        typeId,
        title: cleanTitle,
        slug: cleanSlug,
        locale: locale.trim() || 'en',
        excerpt,
        data: JSON.stringify(data),
        seo: JSON.stringify(seo),
        categoryIds,
        tagIds,
        featured,
        coverImage,
      }
      let rec: ContentEntryRecord
      if (id) {
        const res = await gqlFetch<{ websiteReviseContentEntry: ContentEntryRecord }>(
          REVISE_CONTENT_ENTRY,
          { id, ...variables },
        )
        rec = res.websiteReviseContentEntry
      } else {
        const res = await gqlFetch<{ websitePostContentEntry: ContentEntryRecord }>(
          POST_CONTENT_ENTRY,
          { ...variables, status: 'draft' },
        )
        rec = res.websitePostContentEntry
      }
      if (rec?.id) {
        setId(rec.id)
        setSlug(rec.slug ?? cleanSlug)
        setSlugTouched(true)
        setStatus(rec.status ?? status)
        setPublishedAt(rec.publishedAt ?? '')
        setAuthorName(rec.authorName ?? authorName)
        setAuthorIdState(rec.author ?? rec.authorId ?? authorIdState)
        if (wasNew) onRecordId?.(rec.id)
      }
      const targetId = rec?.id ?? id
      const updatedStatus = rec?.status ?? status
      if (targetId && updatedStatus === 'published') {
        // Keep the public API snapshot in sync when editing a live page/post.
        await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'entry' })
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
      const res = await gqlFetch<{ websiteTranslateContentEntry: ContentEntryRecord }>(TRANSLATE_CONTENT_ENTRY, {
        id,
        locale: chosenTranslateLocale,
      })
      const created = res.websiteTranslateContentEntry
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
      await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'entry' })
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
      await gqlFetch(PUBLISH_CONTENT, { id: targetId, kind: 'entry' })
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
      await gqlFetch(DISCARD_CONTENT_ENTRY, { id })
      await onChanged()
      onBack()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyAction('')
    }
  }

  const previewHref = sitePath(site, finalSlug)

  return (
    <Panel>
      <PanelHeader>
        <Button type="button" size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" />
          {t('website.ui.back')}
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-[var(--kg-text)]">
            {id ? title || entry?.title || 'Entry' : t('website.ui.new_entry')}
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
            {status === 'published' ? t('website.ui.save_entry') : t('website.ui.publish')}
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
                placeholder="Entry title"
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
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                {t('website.ui.content_html')}
              </span>
              <Textarea
                rows={14}
                dir="ltr"
                className="font-mono text-xs"
                value={bodyHtml}
                onChange={(e) => setBodyHtml(e.target.value)}
              />
            </div>
          </div>

          <aside className="space-y-4">
            <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
                {t('website.ui.status')}
              </p>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.content_type')}
                </span>
                <select
                  className="kg-control h-10 w-full px-4 text-sm"
                  value={typeId}
                  onChange={(e) => setTypeId(e.target.value)}
                >
                  <option value="">—</option>
                  {activeTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.title || type.name}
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
              <div className="space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.categories')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {categories.length === 0 ? (
                    <span className="text-xs text-[var(--kg-text-muted)]">—</span>
                  ) : (
                    categories.map((category) => {
                      const checked = categoryIds.includes(category.id)
                      return (
                        <label key={category.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-2 py-1 text-xs">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setCategoryIds((prev) =>
                                e.target.checked
                                  ? [...prev, category.id]
                                  : prev.filter((id) => id !== category.id),
                              )
                            }
                          />
                          {category.name}
                        </label>
                      )
                    })
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.tags')}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {tags.length === 0 ? (
                    <span className="text-xs text-[var(--kg-text-muted)]">—</span>
                  ) : (
                    tags.map((tag) => {
                      const checked = tagIds.includes(tag.id)
                      return (
                        <label key={tag.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-2 py-1 text-xs">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setTagIds((prev) =>
                                e.target.checked ? [...prev, tag.id] : prev.filter((id) => id !== tag.id),
                              )
                            }
                          />
                          {tag.name}
                        </label>
                      )
                    })
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
                  {t('website.ui.cover_image_url')}
                </span>
                <MediaUploadInput
                  value={coverImage}
                  onChange={setCoverImage}
                  ownerModel="content_entry"
                  ownerRecordId={id}
                />
              </div>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                />
                <span className="text-sm text-[var(--kg-text)]">Featured post</span>
              </label>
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
              {publishedAt ? (
                <p className="text-xs text-[var(--kg-text-muted)]">
                  {t('website.ui.published_at')}: {formatDate(publishedAt, locale ?? 'en')}
                </p>
              ) : null}
              <p className="text-xs text-[var(--kg-text-muted)]">
                {site.slug && finalSlug ? sitePath(site, finalSlug) : ''}
              </p>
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
