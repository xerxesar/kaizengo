/** Public (published-only) website content types. */

export type NavItem = {
  title: string
  path: string
  order: number
}

export type Taxonomy = {
  id: string
  name: string
  slug: string
  description?: string | null
  parentId?: string | null
  sortOrder?: number | null
  count?: number | null
}

export type Site = {
  id: string
  title: string
  description?: string | null
  slug: string
  domain?: string | null
  rootMode?: boolean | null
  basePath?: string | null
  logo?: string | null
  favicon?: string | null
  defaultLocale?: string | null
  locales: string[]
  theme: Record<string, unknown> | null
  seoDefaults: Record<string, unknown> | null
  navigation: NavItem[]
}

export type TranslationLink = {
  locale: string
  path: string
  title?: string | null
  kind?: string | null
}

export type Content = {
  id: string
  kind: 'page' | 'entry' | string
  title: string
  slug: string
  path: string
  locale?: string | null
  translationId?: string | null
  translations: TranslationLink[]
  excerpt?: string | null
  body: Record<string, unknown> | null
  seo: Record<string, unknown> | null
  authorName?: string | null
  categories: Taxonomy[]
  tags: Taxonomy[]
  coverImage?: string | null
  featured: boolean
  showInNav: boolean
  sortOrder: number
  ssr: boolean
  version: number
  publishedAt?: string | null
}

/** Authenticated platform session user. */
export type AuthUser = {
  id: string
  orgId: string
  email: string
  name: string
  roles: string[]
}

/** A Puck block in the stored layout JSON. */
export type PuckBlock = {
  type: string
  props: Record<string, unknown>
}

/** Normalized Puck layout data. */
export type PuckData = {
  root: { props: Record<string, unknown> }
  content: PuckBlock[]
  zones?: Record<string, PuckBlock[]>
  schemaVersion?: number
}

export type PuckLayoutInput = PuckData | Record<string, unknown> | string

/** Staff-facing site record (draft/editor GraphQL). */
export type EditorSite = {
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
  theme?: string | null
  seoDefaults?: string | null
  distVersion?: number | null
  distUploadedAt?: string | null
  serveMode?: 'dist' | 'proxy' | string | null
  proxyUrl?: string | null
  updatedAt?: string | null
}

/** Staff-facing page record, including drafts and raw Puck layout JSON. */
export type EditorPage = {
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
  author?: string | null
  authorId?: string | null
  authorName?: string | null
  parentId?: string | null
  showInNav?: boolean | null
  sortOrder?: number | null
  ssr?: boolean | null
  publishAt?: string | null
  expiresAt?: string | null
  publishedAt?: string | null
  updatedAt?: string | null
}

export type PublishedContentResult = {
  id: string
  active: boolean
  version: number
}

export type SeoInput = string | Record<string, unknown> | null

export type CreatePageInput = {
  siteId: string
  title: string
  slug: string
  locale?: string
  layout?: PuckLayoutInput
  excerpt?: string | null
  seo?: SeoInput
  status?: string
  parentId?: string | null
  showInNav?: boolean
  sortOrder?: number
  ssr?: boolean
  publishAt?: string | null
  expiresAt?: string | null
}

export type UpdatePageInput = Partial<CreatePageInput> & {
  siteId?: string
}

export type SavePageInput = UpdatePageInput & {
  id?: string
}
