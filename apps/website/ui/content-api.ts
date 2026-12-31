/** Shared types, GraphQL documents and helpers for the website CMS admin UI. */
import { formatCalendarValue } from '@/lib/calendar-runtime'

export type SiteRecord = {
  id: string
  name: string
  slug: string
  domain?: string | null
  rootMode?: boolean | null
  title?: string | null
  description?: string | null
  logo?: string | null
  favicon?: string | null
  defaultLocale?: string | null
  locales?: string | null
  active?: boolean | null
  devMode?: boolean | null
  theme?: string | null
  seoDefaults?: string | null
  distVersion?: number | null
  distUploadedAt?: string | null
  serveMode?: 'dist' | 'proxy' | string | null
  proxyUrl?: string | null
  updatedAt?: string | null
}

export type PageRecord = {
  id: string
  siteId: string
  title: string
  slug: string
  locale?: string | null
  translationId?: string | null
  layout?: string | null
  excerpt?: string | null
  seo?: string | null
  status: string
  publishAt?: string | null
  expiresAt?: string | null
  publishedAt?: string | null
  author?: string | null
  authorId?: string | null
  authorName?: string | null
  parentId?: string | null
  showInNav?: boolean | null
  sortOrder?: number | null
  ssr?: boolean | null
  updatedAt?: string | null
}

export type ContentTypeRecord = {
  id: string
  name: string
  title: string
  description?: string | null
  schema?: string | null
  active?: boolean | null
  updatedAt?: string | null
}

export type ContentEntryRecord = {
  id: string
  siteId: string
  typeId: string
  locale?: string | null
  translationId?: string | null
  slug: string
  title: string
  excerpt?: string | null
  data?: string | null
  seo?: string | null
  status: string
  publishAt?: string | null
  expiresAt?: string | null
  publishedAt?: string | null
  author?: string | null
  authorId?: string | null
  authorName?: string | null
  categoryIds?: string[] | null
  tagIds?: string[] | null
  featured?: boolean | null
  coverImage?: string | null
  updatedAt?: string | null
}

export type CategoryRecord = {
  id: string
  siteId: string
  name: string
  slug: string
  description?: string | null
  parentId?: string | null
  sortOrder?: number | null
  active?: boolean | null
  updatedAt?: string | null
}

export type TagRecord = {
  id: string
  siteId: string
  name: string
  slug: string
  description?: string | null
  active?: boolean | null
  updatedAt?: string | null
}

const SITE_FIELDS = `id name slug domain rootMode title description logo favicon defaultLocale locales active devMode theme seoDefaults distVersion distUploadedAt serveMode proxyUrl updatedAt`
const PAGE_FIELDS = `id siteId title slug locale translationId layout excerpt seo status author authorId authorName parentId showInNav sortOrder ssr publishAt expiresAt publishedAt updatedAt`
const TYPE_FIELDS = `id name title description schema active updatedAt`
const ENTRY_FIELDS = `id siteId typeId locale translationId slug title excerpt data seo status author authorId authorName categoryIds tagIds featured coverImage publishAt expiresAt publishedAt updatedAt`
const CATEGORY_FIELDS = `id siteId name slug description parentId sortOrder active updatedAt`
const TAG_FIELDS = `id siteId name slug description active updatedAt`

export const SITES_QUERY = `query { websiteSites(orderBy: ["name:asc"]) { ${SITE_FIELDS} } }`
export const PAGES_QUERY = `query { websitePages(orderBy: ["updatedAt:desc"]) { ${PAGE_FIELDS} } }`
export const CONTENT_TYPES_QUERY = `query { websiteContentTypes(orderBy: ["title:asc"]) { ${TYPE_FIELDS} } }`
export const CONTENT_ENTRIES_QUERY = `query { websiteContentEntries(orderBy: ["updatedAt:desc"]) { ${ENTRY_FIELDS} } }`
export const CATEGORIES_QUERY = `query { websiteCategories(orderBy: ["name:asc"]) { ${CATEGORY_FIELDS} } }`
export const TAGS_QUERY = `query { websiteTags(orderBy: ["name:asc"]) { ${TAG_FIELDS} } }`

export const POST_CATEGORY = `mutation (
  $siteId: ID!, $name: String!, $slug: String!, $description: String, $parentId: ID, $sortOrder: Int, $active: Boolean
) {
  websitePostCategory(
    siteId: $siteId, name: $name, slug: $slug, description: $description,
    parentId: $parentId, sortOrder: $sortOrder, active: $active
  ) { ${CATEGORY_FIELDS} }
}`
export const REVISE_CATEGORY = `mutation (
  $id: ID!, $name: String, $slug: String, $description: String, $parentId: ID, $sortOrder: Int, $active: Boolean
) {
  websiteReviseCategory(
    id: $id, name: $name, slug: $slug, description: $description,
    parentId: $parentId, sortOrder: $sortOrder, active: $active
  ) { ${CATEGORY_FIELDS} }
}`
export const DISCARD_CATEGORY = `mutation ($id: ID!) { websiteDiscardCategory(id: $id) }`

export const POST_TAG = `mutation (
  $siteId: ID!, $name: String!, $slug: String!, $description: String, $active: Boolean
) {
  websitePostTag(siteId: $siteId, name: $name, slug: $slug, description: $description, active: $active) { ${TAG_FIELDS} }
}`
export const REVISE_TAG = `mutation (
  $id: ID!, $name: String, $slug: String, $description: String, $active: Boolean
) {
  websiteReviseTag(id: $id, name: $name, slug: $slug, description: $description, active: $active) { ${TAG_FIELDS} }
}`
export const DISCARD_TAG = `mutation ($id: ID!) { websiteDiscardTag(id: $id) }`

export const POST_SITE = `mutation (
  $name: String!, $slug: String!, $domain: String, $rootMode: Boolean, $title: String, $description: String,
  $logo: String, $favicon: String, $defaultLocale: String, $locales: String,
  $active: Boolean, $devMode: Boolean, $theme: String, $seoDefaults: String, $serveMode: String, $proxyUrl: String
) {
  websitePostSite(
    name: $name, slug: $slug, domain: $domain, rootMode: $rootMode, title: $title, description: $description,
    logo: $logo, favicon: $favicon, defaultLocale: $defaultLocale, locales: $locales,
    active: $active, devMode: $devMode, theme: $theme, seoDefaults: $seoDefaults,
    serveMode: $serveMode, proxyUrl: $proxyUrl
  ) { ${SITE_FIELDS} }
}`

export const REVISE_SITE = `mutation (
  $id: ID!, $name: String, $slug: String, $domain: String, $rootMode: Boolean, $title: String, $description: String,
  $logo: String, $favicon: String, $defaultLocale: String, $locales: String,
  $active: Boolean, $devMode: Boolean, $theme: String, $seoDefaults: String, $serveMode: String, $proxyUrl: String
) {
  websiteReviseSite(
    id: $id, name: $name, slug: $slug, domain: $domain, rootMode: $rootMode, title: $title, description: $description,
    logo: $logo, favicon: $favicon, defaultLocale: $defaultLocale, locales: $locales,
    active: $active, devMode: $devMode, theme: $theme, seoDefaults: $seoDefaults,
    serveMode: $serveMode, proxyUrl: $proxyUrl
  ) { ${SITE_FIELDS} }
}`

export const DISCARD_SITE = `mutation ($id: ID!) { websiteDiscardSite(id: $id) }`

export const POST_PAGE = `mutation (
  $siteId: ID!, $title: String!, $slug: String!, $locale: String,
  $excerpt: String, $seo: String, $status: String, $parentId: ID, $showInNav: Boolean,
  $sortOrder: Int, $ssr: Boolean, $publishAt: String, $expiresAt: String
) {
  websitePostPage(
    siteId: $siteId, title: $title, slug: $slug, locale: $locale,
    excerpt: $excerpt, seo: $seo, status: $status, parentId: $parentId,
    showInNav: $showInNav, sortOrder: $sortOrder, ssr: $ssr, publishAt: $publishAt,
    expiresAt: $expiresAt
  ) { ${PAGE_FIELDS} }
}`

export const REVISE_PAGE = `mutation (
  $id: ID!, $siteId: ID, $title: String, $slug: String, $locale: String,
  $excerpt: String, $seo: String, $status: String, $parentId: ID, $showInNav: Boolean,
  $sortOrder: Int, $ssr: Boolean, $publishAt: String, $expiresAt: String
) {
  websiteRevisePage(
    id: $id, siteId: $siteId, title: $title, slug: $slug, locale: $locale,
    excerpt: $excerpt, seo: $seo, status: $status, parentId: $parentId,
    showInNav: $showInNav, sortOrder: $sortOrder, ssr: $ssr, publishAt: $publishAt,
    expiresAt: $expiresAt
  ) { ${PAGE_FIELDS} }
}`

export const DISCARD_PAGE = `mutation ($id: ID!) { websiteDiscardPage(id: $id) }`

export const POST_CONTENT_TYPE = `mutation (
  $name: String!, $title: String!, $description: String, $schema: String, $active: Boolean
) {
  websitePostContentType(
    name: $name, title: $title, description: $description, schema: $schema, active: $active
  ) { ${TYPE_FIELDS} }
}`

export const REVISE_CONTENT_TYPE = `mutation (
  $id: ID!, $name: String, $title: String, $description: String, $schema: String, $active: Boolean
) {
  websiteReviseContentType(
    id: $id, name: $name, title: $title, description: $description, schema: $schema, active: $active
  ) { ${TYPE_FIELDS} }
}`

export const DISCARD_CONTENT_TYPE = `mutation ($id: ID!) { websiteDiscardContentType(id: $id) }`

export const POST_CONTENT_ENTRY = `mutation (
  $siteId: ID!, $typeId: ID!, $locale: String, $slug: String!, $title: String!,
  $excerpt: String, $data: String, $seo: String, $status: String,
  $coverImage: String, $featured: Boolean, $categoryIds: [ID!], $tagIds: [ID!],
  $publishAt: String, $expiresAt: String
) {
  websitePostContentEntry(
    siteId: $siteId, typeId: $typeId, locale: $locale, slug: $slug, title: $title,
    excerpt: $excerpt, data: $data, seo: $seo, status: $status,
    coverImage: $coverImage, featured: $featured,
    categoryIds: $categoryIds, tagIds: $tagIds,
    publishAt: $publishAt, expiresAt: $expiresAt
  ) { ${ENTRY_FIELDS} }
}`

export const REVISE_CONTENT_ENTRY = `mutation (
  $id: ID!, $siteId: ID, $typeId: ID, $locale: String, $slug: String, $title: String,
  $excerpt: String, $data: String, $seo: String, $status: String,
  $coverImage: String, $featured: Boolean, $categoryIds: [ID!], $tagIds: [ID!],
  $publishAt: String, $expiresAt: String
) {
  websiteReviseContentEntry(
    id: $id, siteId: $siteId, typeId: $typeId, locale: $locale, slug: $slug, title: $title,
    excerpt: $excerpt, data: $data, seo: $seo, status: $status,
    coverImage: $coverImage, featured: $featured,
    categoryIds: $categoryIds, tagIds: $tagIds,
    publishAt: $publishAt, expiresAt: $expiresAt
  ) { ${ENTRY_FIELDS} }
}`

export const DISCARD_CONTENT_ENTRY = `mutation ($id: ID!) { websiteDiscardContentEntry(id: $id) }`

export const PUBLISH_CONTENT = `mutation ($id: ID!, $kind: String!) {
  websitePublishContent(id: $id, kind: $kind) { id active version }
}`

export const UNPUBLISH_CONTENT = `mutation ($id: ID!) {
  websiteUnpublishContent(id: $id) { id active version }
}`

export function parseJsonMap(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      /* ignore malformed JSON */
    }
  }
  return {}
}

export function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string')
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string')
    } catch {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  }
  return []
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

export function formatDate(raw: unknown, locale = 'en'): string {
  if (!raw) return ''
  const date = new Date(String(raw))
  if (Number.isNaN(date.getTime())) return String(raw)
  return formatCalendarValue(String(raw), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    locale,
  })
}

export const CONTENT_STATUSES = ['draft', 'in_review', 'approved', 'scheduled', 'published', 'archived'] as const

export function statusVariant(
  status: string,
): 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted' {
  switch (status) {
    case 'published':
      return 'success'
    case 'scheduled':
    case 'in_review':
      return 'warning'
    case 'approved':
      return 'info'
    case 'draft':
      return 'muted'
    case 'archived':
      return 'default'
    default:
      return 'default'
  }
}

export function normalizeSiteDomain(domain?: string | null): string {
  const raw = (domain ?? '').trim().replace(/\/+$/, '')
  if (!raw) return ''
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
}

export function siteBaseLabel(site: Pick<SiteRecord, 'slug' | 'rootMode' | 'domain'>): string {
  if (site.rootMode) {
    const origin = normalizeSiteDomain(site.domain)
    if (origin) return `${origin.replace(/^https?:\/\//i, '')}/`
  }
  return `/s/${site.slug}`
}

export function sitePath(
  site: Pick<SiteRecord, 'slug' | 'rootMode' | 'domain'>,
  path?: string | null,
): string {
  const clean = (path ?? '').replace(/^\/+|\/+$/g, '')
  if (site.rootMode) {
    const origin = normalizeSiteDomain(site.domain)
    if (origin) {
      if (!clean || clean === 'home') return `${origin}/`
      return `${origin}/${clean}`
    }
  }
  if (!clean || clean === 'home') return `/s/${site.slug}`
  return `/s/${site.slug}/${clean}`
}

export function siteEditorPath(
  site: Pick<SiteRecord, 'slug' | 'rootMode' | 'domain'>,
  pageId?: string,
): string {
  const pageQuery = pageId ? `?page=${encodeURIComponent(pageId)}` : ''
  if (site.rootMode) {
    const origin = normalizeSiteDomain(site.domain)
    if (origin) return `${origin}/edit/${pageQuery}`
  }
  return `/s/${encodeURIComponent(site.slug)}/edit/${pageQuery}`
}

export function siteContentPath(siteId?: string): string {
  return siteId ? `/app/website/content?site=${encodeURIComponent(siteId)}` : '/app/website/content'
}

export const SITES_PATH = '/app/website/sites'
export const ACTIVE_SITE_KEY = 'website:activeSiteId'

export function rememberActiveSite(siteId: string) {
  try {
    if (siteId) localStorage.setItem(ACTIVE_SITE_KEY, siteId)
  } catch {
    /* ignore */
  }
}

export function readRememberedSite(): string {
  try {
    return localStorage.getItem(ACTIVE_SITE_KEY) ?? ''
  } catch {
    return ''
  }
}

export type SiteSeedResult = {
  applied: boolean
  error?: string
  warnings?: string[]
  siteOptions?: boolean
  contentTypes?: number
  categories?: number
  tags?: number
  pages?: number
  posts?: number
  redirects?: number
}

export type DistUploadResult = {
  version: number
  files: number
  bytes: number
  uploadedAt: string
  seed?: SiteSeedResult
}

export async function uploadSiteDist(
  siteId: string,
  file: File,
  options: { seed?: boolean } = {},
): Promise<DistUploadResult> {
  const form = new FormData()
  form.append('file', file)
  if (options.seed) form.append('seed', 'true')
  const res = await fetch(`/api/website/sites/${encodeURIComponent(siteId)}/dist`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : `Upload failed (${res.status})`)
  }
  return body as unknown as DistUploadResult
}

export async function deleteSiteDist(siteId: string): Promise<void> {
  const res = await fetch(`/api/website/sites/${encodeURIComponent(siteId)}/dist`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
    throw new Error(typeof body.error === 'string' ? body.error : `Delete failed (${res.status})`)
  }
}

export async function reloadSiteSeed(siteId: string): Promise<{ seed: SiteSeedResult }> {
  const res = await fetch(`/api/website/sites/${encodeURIComponent(siteId)}/seed`, {
    method: 'POST',
    credentials: 'include',
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    throw new Error(typeof body.error === 'string' ? body.error : `Seed reload failed (${res.status})`)
  }
  return body as unknown as { seed: SiteSeedResult }
}

export const TRANSLATE_PAGE = `mutation ($id: ID!, $locale: String!) {
  websiteTranslatePage(id: $id, locale: $locale) { ${PAGE_FIELDS} }
}`

export const TRANSLATE_CONTENT_ENTRY = `mutation ($id: ID!, $locale: String!) {
  websiteTranslateContentEntry(id: $id, locale: $locale) { ${ENTRY_FIELDS} }
}`
