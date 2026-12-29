/**
 * KaizenGo Website SDK.
 *
 * Integrations:
 * - public content API: `client.getSite()`, `getContent()`, `listPosts()`, …
 * - auth: `client.auth.login()`, `logout()`, `me()`, `requireUser()`
 * - page editing / Puck state saving: `client.editor.*`
 * - low-level helpers: `client.request()`, `client.query()`, `client.staffQuery()`
 */

export {
  KaizenGoClient,
  QUERIES,
  getKaizenGoClient,
  type KaizenGoClientOptions,
  type RequestTarget,
} from './client'
export { KaizenGoAuth } from './auth'
export { KaizenGoEditor } from './editor'
export {
  KaizenGoAuthError,
  KaizenGoError,
  KaizenGoGraphQLError,
  KaizenGoHttpError,
  errorMessageFromBody,
} from './errors'
export {
  contentHref,
  entryHtml,
  formatDate,
  parseJsonMap,
  parseStringList,
  resolveAssetUrl,
  rewriteHtmlAssetUrls,
  rewritePuckDataAssets,
  serializePuckData,
  siteBasePath,
  slugify,
  themeCssVars,
  toPuckData,
} from './helpers'
export type {
  AuthUser,
  Content,
  CreatePageInput,
  EditorPage,
  EditorSite,
  NavItem,
  PuckBlock,
  PuckData,
  PuckLayoutInput,
  PublishedContentResult,
  SavePageInput,
  SeoInput,
  Site,
  Taxonomy,
  TranslationLink,
  UpdatePageInput,
} from './types'
