import type { KaizenGoClient } from './client'
import { KaizenGoError } from './errors'
import { parseJsonMap, serializePuckData, toPuckData } from './helpers'
import type {
  CreatePageInput,
  EditorPage,
  EditorSite,
  PuckData,
  PuckLayoutInput,
  PublishedContentResult,
  SavePageInput,
  SeoInput,
  UpdatePageInput,
} from './types'

const SITE_FIELDS = `id name slug domain rootMode title description logo favicon defaultLocale locales active theme seoDefaults distVersion distUploadedAt serveMode proxyUrl updatedAt`
const PAGE_FIELDS = `id siteId title slug locale translationId layout excerpt seo status author authorId authorName parentId showInNav sortOrder ssr publishAt expiresAt publishedAt updatedAt`

const STAFF_SITES_QUERY = `query WebsiteSites { websiteSites(orderBy: ["name:asc"]) { ${SITE_FIELDS} } }`
const STAFF_SITE_QUERY = `query WebsiteSite($id: ID!) { websiteSite(id: $id) { ${SITE_FIELDS} } }`
const STAFF_PAGES_QUERY = `query WebsitePages { websitePages(orderBy: ["updatedAt:desc"]) { ${PAGE_FIELDS} } }`
const STAFF_PAGE_QUERY = `query WebsitePage($id: ID!) { websitePage(id: $id) { ${PAGE_FIELDS} } }`

const POST_PAGE_MUTATION = `mutation (
  $siteId: ID!, $title: String!, $slug: String!, $locale: String, $layout: String,
  $excerpt: String, $seo: String, $status: String, $parentId: ID, $showInNav: Boolean,
  $sortOrder: Int, $ssr: Boolean, $publishAt: String, $expiresAt: String
) {
  websitePostPage(
    siteId: $siteId, title: $title, slug: $slug, locale: $locale, layout: $layout,
    excerpt: $excerpt, seo: $seo, status: $status, parentId: $parentId,
    showInNav: $showInNav, sortOrder: $sortOrder, ssr: $ssr, publishAt: $publishAt,
    expiresAt: $expiresAt
  ) { ${PAGE_FIELDS} }
}`

const REVISE_PAGE_MUTATION = `mutation (
  $id: ID!, $siteId: ID, $title: String, $slug: String, $locale: String, $layout: String,
  $excerpt: String, $seo: String, $status: String, $parentId: ID, $showInNav: Boolean,
  $sortOrder: Int, $ssr: Boolean, $publishAt: String, $expiresAt: String
) {
  websiteRevisePage(
    id: $id, siteId: $siteId, title: $title, slug: $slug, locale: $locale, layout: $layout,
    excerpt: $excerpt, seo: $seo, status: $status, parentId: $parentId,
    showInNav: $showInNav, sortOrder: $sortOrder, ssr: $ssr, publishAt: $publishAt,
    expiresAt: $expiresAt
  ) { ${PAGE_FIELDS} }
}`

const PUBLISH_PAGE_MUTATION = `mutation ($id: ID!, $kind: String!) {
  websitePublishContent(id: $id, kind: $kind) { id active version }
}`

const UNPUBLISH_PAGE_MUTATION = `mutation ($id: ID!) {
  websiteUnpublishContent(id: $id) { id active version }
}`

const TRANSLATE_PAGE_MUTATION = `mutation ($id: ID!, $locale: String!) {
  websiteTranslatePage(id: $id, locale: $locale) { ${PAGE_FIELDS} }
}`

const DISCARD_PAGE_MUTATION = `mutation ($id: ID!) { websiteDiscardPage(id: $id) }`

function normalizeLayout(layout: PuckLayoutInput): string {
  return serializePuckData(layout)
}

function normalizeSeo(seo: SeoInput | undefined): string | undefined {
  if (seo === undefined) return undefined
  if (seo === null) return '{}'
  if (typeof seo === 'string') return seo
  return JSON.stringify(seo)
}

function createVariables(input: CreatePageInput): Record<string, unknown> {
  return {
    siteId: input.siteId,
    title: input.title,
    slug: input.slug,
    locale: input.locale ?? 'en',
    layout: normalizeLayout(input.layout ?? { root: { props: {} }, content: [] }),
    excerpt: input.excerpt ?? '',
    seo: normalizeSeo(input.seo ?? {}) ?? '{}',
    status: input.status ?? 'draft',
    parentId: input.parentId ?? undefined,
    showInNav: input.showInNav ?? true,
    sortOrder: input.sortOrder ?? 0,
    ssr: input.ssr ?? false,
    publishAt: input.publishAt ?? undefined,
    expiresAt: input.expiresAt ?? undefined,
  }
}

function updateVariables(id: string, patch: UpdatePageInput): Record<string, unknown> {
  const variables: Record<string, unknown> = { id }
  if (patch.siteId !== undefined) variables.siteId = patch.siteId
  if (patch.title !== undefined) variables.title = patch.title
  if (patch.slug !== undefined) variables.slug = patch.slug
  if (patch.locale !== undefined) variables.locale = patch.locale
  if (patch.layout !== undefined) variables.layout = normalizeLayout(patch.layout)
  if (patch.excerpt !== undefined) variables.excerpt = patch.excerpt ?? ''
  if (patch.seo !== undefined) variables.seo = normalizeSeo(patch.seo)
  if (patch.status !== undefined) variables.status = patch.status
  if (patch.parentId !== undefined) variables.parentId = patch.parentId
  if (patch.showInNav !== undefined) variables.showInNav = patch.showInNav
  if (patch.sortOrder !== undefined) variables.sortOrder = patch.sortOrder
  if (patch.ssr !== undefined) variables.ssr = patch.ssr
  if (patch.publishAt !== undefined) variables.publishAt = patch.publishAt ?? ''
  if (patch.expiresAt !== undefined) variables.expiresAt = patch.expiresAt ?? ''
  return variables
}

/**
 * Authenticated page editing integration.
 *
 * Drafts and Puck layouts are read/written through the platform GraphQL API.
 * Saving a page that is already `published` can refresh the public snapshot
 * automatically (`republish`, default true), matching the admin editor.
 */
export class KaizenGoEditor {
  constructor(private readonly client: KaizenGoClient) {}

  async listSites(): Promise<EditorSite[]> {
    const data = await this.client.staffQuery<{ websiteSites: EditorSite[] }>(STAFF_SITES_QUERY)
    return data.websiteSites ?? []
  }

  async getSite(id: string): Promise<EditorSite | null> {
    const data = await this.client.staffQuery<{ websiteSite: EditorSite | null }>(STAFF_SITE_QUERY, {
      id,
    })
    return data.websiteSite ?? null
  }

  async getSiteBySlug(slug: string): Promise<EditorSite | null> {
    const sites = await this.listSites()
    return sites.find((site) => site.slug === slug) ?? null
  }

  async listPages(options: { siteId?: string } = {}): Promise<EditorPage[]> {
    const data = await this.client.staffQuery<{ websitePages: EditorPage[] }>(STAFF_PAGES_QUERY)
    const pages = data.websitePages ?? []
    return options.siteId ? pages.filter((page) => page.siteId === options.siteId) : pages
  }

  async getPage(id: string): Promise<EditorPage | null> {
    const data = await this.client.staffQuery<{ websitePage: EditorPage | null }>(STAFF_PAGE_QUERY, {
      id,
    })
    return data.websitePage ?? null
  }

  /** Parse a page's stored layout into normalized Puck data. */
  getPagePuckData(page: Pick<EditorPage, 'layout'> | string | null | undefined): PuckData {
    const layout = page && typeof page === 'object' ? page.layout : page
    return toPuckData(layout)
  }

  /** Parse a page's stored SEO JSON. */
  getPageSeo(page: Pick<EditorPage, 'seo'>): Record<string, unknown> {
    return parseJsonMap(page.seo)
  }

  async createPage(input: CreatePageInput): Promise<EditorPage> {
    if (!input.siteId || !input.title || !input.slug) {
      throw new KaizenGoError('createPage requires siteId, title, and slug')
    }
    const data = await this.client.staffQuery<{ websitePostPage: EditorPage }>(
      POST_PAGE_MUTATION,
      createVariables(input),
    )
    return data.websitePostPage
  }

  async updatePage(id: string, patch: UpdatePageInput): Promise<EditorPage> {
    if (!id) throw new KaizenGoError('updatePage requires a page id')
    const data = await this.client.staffQuery<{ websiteRevisePage: EditorPage }>(
      REVISE_PAGE_MUTATION,
      updateVariables(id, patch),
    )
    return data.websiteRevisePage
  }

  /**
   * Save the fields of a page. Creates a draft when `id` is absent; updates
   * otherwise. If the resulting page is published, the public snapshot is
   * refreshed unless `republish: false`.
   */
  async savePage(
    input: SavePageInput,
    options: { republish?: boolean } = {},
  ): Promise<EditorPage> {
    const { id, ...patch } = input
    let page: EditorPage
    if (id) {
      page = await this.updatePage(id, patch)
    } else {
      if (!patch.siteId || !patch.title || !patch.slug) {
        throw new KaizenGoError('savePage requires siteId, title, and slug when creating a page')
      }
      page = await this.createPage(patch as CreatePageInput)
    }
    if (page.status === 'published' && options.republish !== false) {
      await this.publishPage(page.id)
    }
    return page
  }

  /**
   * Save Puck layout data for a page. Accepts Puck editor `Data`, a layout
   * object, or a JSON string. If the page is already published, its public
   * snapshot is refreshed by default (`republish: false` opts out).
   */
  async savePageLayout(
    pageId: string,
    layout: PuckLayoutInput,
    options: { republish?: boolean } = {},
  ): Promise<EditorPage> {
    const page = await this.updatePage(pageId, { layout })
    if (page.status === 'published' && options.republish !== false) {
      await this.publishPage(pageId)
    }
    return page
  }

  async publishPage(pageId: string): Promise<PublishedContentResult> {
    const data = await this.client.staffQuery<{ websitePublishContent: PublishedContentResult }>(
      PUBLISH_PAGE_MUTATION,
      { id: pageId, kind: 'page' },
    )
    return data.websitePublishContent
  }

  async unpublishPage(pageId: string): Promise<PublishedContentResult> {
    const data = await this.client.staffQuery<{ websiteUnpublishContent: PublishedContentResult }>(
      UNPUBLISH_PAGE_MUTATION,
      { id: pageId },
    )
    return data.websiteUnpublishContent
  }

  async translatePage(pageId: string, locale: string): Promise<EditorPage> {
    const data = await this.client.staffQuery<{ websiteTranslatePage: EditorPage }>(
      TRANSLATE_PAGE_MUTATION,
      { id: pageId, locale },
    )
    return data.websiteTranslatePage
  }

  async deletePage(pageId: string): Promise<boolean> {
    const data = await this.client.staffQuery<{ websiteDiscardPage: boolean }>(
      DISCARD_PAGE_MUTATION,
      { id: pageId },
    )
    return Boolean(data.websiteDiscardPage)
  }
}
