/**
 * KaizenGo Website SDK.
 *
 * Works in Next.js Server Components, Route Handlers, `next build` (static
 * export) and the browser. Configure with env vars or constructor options:
 *
 *   NEXT_PUBLIC_SITE_SLUG=kaizengo
 *   KAIZENGO_API_URL=http://localhost:8080           (server-side)
 *   NEXT_PUBLIC_KAIZENGO_API_URL=http://localhost:8080 (browser/cross-origin)
 *   NEXT_PUBLIC_KAIZENGO_PLATFORM_URL=...            (optional separate staff/auth origin)
 */

import { KaizenGoAuth } from './auth'
import { KaizenGoEditor } from './editor'
import {
  KaizenGoAuthError,
  KaizenGoError,
  KaizenGoGraphQLError,
  KaizenGoHttpError,
  errorMessageFromBody,
} from './errors'
import type { Content, NavItem, Site, Taxonomy } from './types'

export type KaizenGoClientOptions = {
  siteSlug?: string
  /** Base URL for the public content API. */
  apiUrl?: string
  /** Base URL for auth and staff GraphQL. Defaults to `apiUrl`. */
  platformUrl?: string
  fetchOptions?: RequestInit
}

export type RequestTarget = 'api' | 'platform'

type GraphQLResponse<T> = {
  data?: T
  errors?: Array<{ message?: string }>
}

const SITE_FIELDS = `
  id title description slug domain rootMode basePath logo favicon defaultLocale locales
  theme seoDefaults
  navigation { title path order }
`

const CONTENT_FIELDS = `
  id kind title slug path locale translationId translations { locale path title kind } excerpt body seo authorName
  categories { id name slug description parentId sortOrder count }
  tags { id name slug description parentId sortOrder count }
  coverImage featured showInNav sortOrder ssr version publishedAt
`

export const QUERIES = {
  site: `query Site { site { ${SITE_FIELDS} } }`,
  navigation: `query Navigation($locale: String) { navigation(locale: $locale) { title path order } }`,
  content: `query Content($path: String!, $locale: String) { content(path: $path, locale: $locale) { ${CONTENT_FIELDS} } }`,
  page: `query Page($slug: String!, $locale: String) { page(slug: $slug, locale: $locale) { ${CONTENT_FIELDS} } }`,
  pages: `query Pages($locale: String) { pages(locale: $locale) { ${CONTENT_FIELDS} } }`,
  posts: `query Posts($locale: String, $category: String, $tag: String, $featured: Boolean, $q: String) {
    posts(locale: $locale, category: $category, tag: $tag, featured: $featured, q: $q) { ${CONTENT_FIELDS} }
  }`,
  post: `query Post($slug: String!, $locale: String) { post(slug: $slug, locale: $locale) { ${CONTENT_FIELDS} } }`,
  categories: `query Categories($locale: String) { categories(locale: $locale) { id name slug description parentId sortOrder count } }`,
  tags: `query Tags($locale: String) { tags(locale: $locale) { id name slug description parentId sortOrder count } }`,
} as const

function trimBase(value: string): string {
  return value.replace(/\/+$/, '')
}

function joinUrl(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  const suffix = path.startsWith('/') ? path : `/${path}`
  return `${trimBase(base)}${suffix}`
}

function mergeHeaders(...sources: Array<HeadersInit | undefined>): Headers {
  const headers = new Headers()
  for (const source of sources) {
    if (!source) continue
    new Headers(source).forEach((value, key) => headers.set(key, value))
  }
  return headers
}

async function parseHTTPResponse<T>(response: Response): Promise<T> {
  const text = response.status === 204 ? '' : await response.text()
  let parsed: unknown = undefined
  if (text) {
    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('json')) {
      try {
        parsed = JSON.parse(text) as unknown
      } catch {
        parsed = text
      }
    } else {
      parsed = text
    }
  }
  if (!response.ok) {
    const message =
      errorMessageFromBody(parsed) ||
      response.statusText ||
      `KaizenGo request failed (${response.status})`
    throw new KaizenGoHttpError(response.status, message, parsed)
  }
  return (parsed ?? undefined) as T
}

export class KaizenGoClient {
  readonly siteSlug: string
  readonly apiUrl: string
  readonly platformUrl: string
  readonly fetchOptions: RequestInit
  readonly endpoint: string
  readonly staffEndpoint: string
  readonly auth: KaizenGoAuth
  readonly editor: KaizenGoEditor

  constructor(options: KaizenGoClientOptions = {}) {
    this.siteSlug = (
      options.siteSlug ||
      process.env.NEXT_PUBLIC_SITE_SLUG ||
      process.env.SITE_SLUG ||
      'kaizengo'
    ).trim()
    // Server-side requests need an absolute URL; browser requests can use the
    // current origin when the site is served by the KaizenGo platform itself.
    const configuredApi = (
      options.apiUrl ||
      process.env.KAIZENGO_API_URL ||
      process.env.NEXT_PUBLIC_KAIZENGO_API_URL ||
      ''
    ).replace(/\/+$/, '')
    const isBrowser = typeof window !== 'undefined'
    this.apiUrl = configuredApi || (isBrowser ? '' : 'http://localhost:8080')

    const configuredPlatform = (
      options.platformUrl !== undefined
        ? options.platformUrl
        : process.env.NEXT_PUBLIC_KAIZENGO_PLATFORM_URL || process.env.KAIZENGO_PLATFORM_URL || ''
    ).replace(/\/+$/, '')
    this.platformUrl = configuredPlatform || this.apiUrl

    this.fetchOptions = options.fetchOptions ?? {}
    this.endpoint = `${this.apiUrl}/api/website/public/sites/${encodeURIComponent(this.siteSlug)}/graphql`
    this.staffEndpoint = `${this.platformUrl}/graphql`

    this.auth = new KaizenGoAuth(this)
    this.editor = new KaizenGoEditor(this)
  }

  /**
   * Low-level REST helper. JSON response bodies are parsed, non-2xx responses
   * throw `KaizenGoHttpError`, and session cookies are sent by default.
   */
  async request<T>(
    path: string,
    init: RequestInit = {},
    options: { target?: RequestTarget } = {},
  ): Promise<T> {
    const base = options.target === 'platform' ? this.platformUrl : this.apiUrl
    const headers = mergeHeaders(this.fetchOptions.headers, init.headers)
    headers.set('Accept', 'application/json')
    if (
      init.body !== undefined &&
      init.body !== null &&
      typeof init.body === 'string' &&
      !headers.has('Content-Type')
    ) {
      headers.set('Content-Type', 'application/json')
    }
    const response = await fetch(joinUrl(base, path), {
      credentials: 'include',
      ...this.fetchOptions,
      ...init,
      headers,
    })
    return parseHTTPResponse<T>(response)
  }

  private async executeGraphQL<T>(
    endpoint: string,
    query: string,
    variables?: Record<string, unknown>,
    init?: RequestInit,
    requireAuth = false,
  ): Promise<T> {
    const headers = mergeHeaders(this.fetchOptions.headers, init?.headers)
    headers.set('Content-Type', 'application/json')
    headers.set('Accept', 'application/json')
    const response = await fetch(endpoint, {
      credentials: 'include',
      ...this.fetchOptions,
      ...init,
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables: variables ?? {} }),
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      if (requireAuth && response.status === 401) {
        throw new KaizenGoAuthError(errorMessageFromBody(text) || 'Authentication required')
      }
      const message =
        errorMessageFromBody(text) ||
        response.statusText ||
        `KaizenGo GraphQL ${response.status}`
      throw new KaizenGoHttpError(response.status, message, text)
    }
    let payload: GraphQLResponse<T>
    try {
      payload = (await response.json()) as GraphQLResponse<T>
    } catch {
      throw new KaizenGoError('KaizenGo GraphQL returned invalid JSON')
    }
    if (payload.errors?.length) {
      throw new KaizenGoGraphQLError(
        payload.errors.map((error) => error.message || 'GraphQL error'),
      )
    }
    if (!payload.data) {
      throw new KaizenGoError('KaizenGo GraphQL returned no data')
    }
    return payload.data
  }

  /** Query the public, published-only GraphQL endpoint for this site. */
  async query<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    return this.executeGraphQL<T>(this.endpoint, query, variables)
  }

  /**
   * Query the authenticated platform GraphQL endpoint (drafts, pages, site
   * settings). Requires a valid KaizenGo session cookie or an Authorization
   * header supplied through `fetchOptions`/`init`.
   */
  async staffQuery<T>(
    query: string,
    variables?: Record<string, unknown>,
    init?: RequestInit,
  ): Promise<T> {
    return this.executeGraphQL<T>(this.staffEndpoint, query, variables, init, true)
  }

  async getSite(): Promise<Site> {
    const data = await this.query<{ site: Site }>(QUERIES.site)
    return data.site
  }

  async getNavigation(locale?: string): Promise<NavItem[]> {
    const data = await this.query<{ navigation: NavItem[] }>(QUERIES.navigation, { locale })
    return data.navigation ?? []
  }

  async getContent(path: string, locale?: string): Promise<Content | null> {
    const data = await this.query<{ content: Content | null }>(QUERIES.content, { path, locale })
    return data.content
  }

  async getPage(slug: string, locale?: string): Promise<Content | null> {
    const data = await this.query<{ page: Content | null }>(QUERIES.page, { slug, locale })
    return data.page
  }

  async listPages(locale?: string): Promise<Content[]> {
    const data = await this.query<{ pages: Content[] }>(QUERIES.pages, { locale })
    return data.pages ?? []
  }

  async listPosts(
    options: {
      locale?: string
      category?: string
      tag?: string
      featured?: boolean
      q?: string
    } = {},
  ): Promise<Content[]> {
    const data = await this.query<{ posts: Content[] }>(QUERIES.posts, options)
    return data.posts ?? []
  }

  async getPost(slug: string, locale?: string): Promise<Content | null> {
    const data = await this.query<{ post: Content | null }>(QUERIES.post, { slug, locale })
    return data.post
  }

  async listCategories(locale?: string): Promise<Taxonomy[]> {
    const data = await this.query<{ categories: Taxonomy[] }>(QUERIES.categories, { locale })
    return data.categories ?? []
  }

  async listTags(locale?: string): Promise<Taxonomy[]> {
    const data = await this.query<{ tags: Taxonomy[] }>(QUERIES.tags, { locale })
    return data.tags ?? []
  }
}

let defaultClient: KaizenGoClient | null = null

/** Shared client configured from `NEXT_PUBLIC_SITE_SLUG` and `KAIZENGO_API_URL`. */
export function getKaizenGoClient(): KaizenGoClient {
  if (!defaultClient) defaultClient = new KaizenGoClient()
  return defaultClient
}
