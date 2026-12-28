# KaizenGo Website Boilerplate (Next.js)

Next.js 16 starter for building a website on top of the KaizenGo Website CMS.

It is a **runtime app shell**: the build has zero dependency on backend page
definitions, site config, navigation or posts. Everything is fetched live from
the KaizenGo GraphQL API when the page loads, so backend Page Builder (Puck)
changes, new pages, new posts and navigation edits appear immediately — no
rebuild required after publishing.

Included:

- **Clean URLs without hashes** — `/platform`, `/about`, `/blog`, `/blog/my-post`
  work as real paths via the browser History API and KaizenGo's dist fallback.
- **Puck page renderer** — `@puckeditor/core` `<Render>` with the same block
  names/props as the admin page builder (`Hero`, `Heading`, `RichText`,
  `FeatureGrid`, `Stats`, `CTA`, `Image`, `Gallery`, `Quote`, `FAQ`).
- **KaizenGo SDK** — `lib/kaizengo/`: public content client, session auth
  (`auth.login/logout/me`), page editing + Puck state saving (`editor.*`), and
  API helpers (`request`, `query`, `staffQuery`, query documents, data types).
- **Blog** — posts list and detail with categories, tags, cover image, author.
- **Theming** — site `theme` JSON (colors, fonts, radius, max width, footer) becomes CSS variables used by both the public site and the Puck editor preview; blocks use theme-aware tones and spacing.
- **26 categorized blocks** — Layout (Section, Columns, Three columns, Spacer, Divider), Landing & marketing (Landing header, Hero, Feature showcase, Feature grid, Stats, Logo cloud, Testimonials, Pricing table, Steps, CTA), Content (Heading, Rich text, Quote, FAQ, Team, Timeline, Callout, Contact info), Media (Image, Gallery, Video).
- **Backend-independent build** — `npm run build` never calls the API and works
  offline / before the backend is running.

## Quick start

```bash
cd apps/website/boilerplate
npm install
NEXT_PUBLIC_SITE_SLUG=kaizengo npm run dev
# open http://localhost:3000/s/kaizengo/
```

`NEXT_PUBLIC_SITE_SLUG` sets `basePath = /s/<slug>` at build/dev time; it does
not fetch or need site content. The default is `kaizengo`.

## Build and upload as a dist

```bash
NEXT_PUBLIC_SITE_SLUG=kaizengo npm run build
# out/ contains index.html + assets only — no per-page backend data

cd out && zip -r ../../../../bin/kaizengo-site.zip .
# Upload from: KaizenGo → Website → Sites → <site> → Upload website dist (.zip)
```

Then open `http://localhost:8080/s/kaizengo/`.

The exported `index.html` is a runtime shell. KaizenGo's dist server serves it
for `/s/<siteSlug>/...` paths (extensionless fallback), and the app resolves the
current path (`about`, `blog/hello-world`, anything published later) in the
browser via GraphQL.

> Because the uploaded artfact is static files served by KaizenGo, page content
> is rendered client-side at runtime. If you later host Next on a Node server
> and want true per-request SSR, keep the same SDK/GraphQL queries and move the
> route loading into server components.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SITE_SLUG` | `kaizengo` | Site slug; sets `basePath = /s/<slug>` at build time |
| `NEXT_PUBLIC_KAIZENGO_API_URL` | current origin | Override KaizenGo API origin if the frontend is hosted elsewhere |
| `NEXT_PUBLIC_KAIZENGO_PLATFORM_URL` | same as `apiUrl` | Optional separate origin for auth + staff GraphQL |

`npm run build` does not require `KAIZENGO_API_URL` or a running backend.

## Locales

- **Site** has `locales` (e.g. `["en", "fa"]`) and `defaultLocale`.
- **Page / Post** has a `locale` field (defaults to the site's default locale). The editor locale selector lists the site's locales; you can create the same `slug`/`path` for multiple locales because uniqueness is `(siteId, locale, slug/path)`.
- Publishing copies the record's locale into `published_content.locale`.
- Public REST and GraphQL queries take an optional `locale` argument and default to `site.defaultLocale` when omitted. A page published only under `fa` is not returned for `en` queries.
- `SiteApp` picks the runtime locale from `?lang=<locale>`, then localStorage (`kg-website-locale:<siteSlug>`), then `site.defaultLocale`, and shows a language selector when the site has multiple locales. The selected locale is sent to every GraphQL query and updates `<html lang/dir>`.
- There is no automatic translation fallback yet: if a page isn't published for the selected locale, it resolves as not found unless you add fallback logic.

## Per-page SSR

- Each page has an `ssr` flag in the Page Editor ("Server-side render (SSR)") stored on `page.ssr` and copied to `published_content.ssr` / GraphQL `Content.ssr`.
- **Static export upload** (default `npm run build`): dists are static files, so rendered content is loaded at runtime by `SiteApp`; the `ssr` flag does not change static hosting behavior.
- **Node/standalone runtime** (`NEXT_OUTPUT=standalone npm run build && npm start`): `app/[...slug]/page.tsx` fetches content per request. Pages with `ssr: true` are rendered server-side using Puck's RSC `<Render>` (`components/ServerPage.tsx`), including theme/header/footer/SEO metadata; other paths fall back to the `SiteApp` client runtime.
- The static export build still makes zero API calls: `generateStaticParams` emits only an empty placeholder route for `[...slug]`.

## Multi-language content & language switch

- Pages and posts support a `locale` field and a `translationId` grouping translations of the same entity.
- In the Page/Post editor, the **Translations** panel lists sibling translations and lets you create a new draft translation for any other site locale (copies layout/content/metadata; slug stays the same per-locale).
- Publishing copies `translationId` into published snapshots; the public API/GraphQL returns `translationId` and `translations: [{locale,path,title,kind}]`.
- `components/LanguageSwitcher.tsx` is rendered in the site header when the site has multiple locales. Switching locale navigates to the translated page/post path when available, otherwise falls back to home/blog in that locale, and remembers the choice in `localStorage` / `?lang=`.
- **RTL languages** (`fa`, `ar`, `he`, `ur`) automatically set `<html lang dir="rtl">` and the shared CSS uses logical properties (`margin-inline`, `padding-inline`, `border-inline-start`) to mirror layouts. `ServerPage` sets `lang/dir` for SSR pages too.

## Serving a site from a proxied address

In Sites management, a site's **Serve mode** can be:

- `dist` — serve an uploaded web dist zip (default)
- `proxy` — reverse-proxy `/s/<siteSlug>/...` to a configured URL (e.g. `http://localhost:3000` for a live Next.js SSR server). The path is preserved, so run Next with `basePath=/s/<siteSlug>`; headers `X-Forwarded-Host` / `X-Forwarded-Proto` are added.

## GraphQL API & SDK

KaizenGo exposes a read-only public GraphQL endpoint per site:

```text
POST /api/website/public/sites/{siteSlug}/graphql
```

Queries: `site`, `navigation(locale)`, `pages(locale)`, `page(slug, locale)`, `content(path, locale)`, `posts(locale, category, tag, featured, q)`, `post(slug, locale)`, `categories(locale)`, `tags(locale)`.

The SDK lives in `lib/kaizengo/` and works in Server Components, Route
Handlers, static-export builds and the browser. It has three integrations:

### 1. Public content API + API helpers

```ts
import { getKaizenGoClient, contentHref, entryHtml } from '@/lib/kaizengo'

const client = getKaizenGoClient()
const site = await client.getSite()
const page = await client.getPage('about')
const posts = await client.listPosts({ category: 'news', featured: true })
const post = await client.getPost('hello-world')
const html = entryHtml(post)
```

Low-level helpers on the same client:

```ts
// Public GraphQL
const data = await client.query<{ posts: Array<{ title: string; slug: string }> }>(
  `query { posts { title slug path } }`,
)

// Authenticated platform GraphQL (drafts, pages, site settings)
const meQuery = await client.staffQuery(`query { me { id email name roles } }`)

// Generic REST helper (JSON parsed, session cookie included by default)
const response = await client.request<{ ok: boolean }>('/api/website/public/sites/kaizengo')
```

Errors are typed: `KaizenGoHttpError`, `KaizenGoGraphQLError`,
`KaizenGoAuthError`. The client chooses endpoints from
`NEXT_PUBLIC_SITE_SLUG`, `KAIZENGO_API_URL` (server), or the current origin
(browser). In production the site is served under KaizenGo at
`/s/<siteSlug>/`, so public/auth/staff calls are same-origin.

### 2. Auth

`/auth/*` session cookies are handled by `client.auth`:

```ts
const user = await client.auth.login('admin@kaizengo.local', 'changeme')
const current = await client.auth.me() // AuthUser | null (401 -> null)
await client.auth.logout()
const required = await client.auth.requireUser() // throws KaizenGoAuthError if absent
```

For React views there is a browser hook at `@/lib/kaizengo/react`:

```tsx
import { useKaizenGoAuth } from '@/lib/kaizengo/react'

const { user, loading, authenticated, login, logout, refresh } = useKaizenGoAuth()
```

### 3. Page editing + Puck state saving

`client.editor` reads/writes draft pages and Puck layouts through the
authenticated platform GraphQL API. Saving a published page refreshes the
public snapshot by default.

```ts
import { getKaizenGoClient, serializePuckData, toPuckData } from '@/lib/kaizengo'

const { editor } = getKaizenGoClient()
const site = await editor.getSiteBySlug('kaizengo')
const pages = await editor.listPages({ siteId: site?.id })
const page = await editor.getPage(pages[0].id)

// Normalized Puck data for <Puck data={...} /> or <Render data={...} />
const data = toPuckData(page?.layout)

// Save the layout from Puck's onChange/onPublish
await editor.savePageLayout(page.id, data) // auto-republishes if page.status === 'published'
await editor.savePageLayout(page.id, serializePuckData(data), { republish: false })

// Or save metadata + layout together (creates when id is absent)
const saved = await editor.savePage({
  id: page.id,
  siteId: page.siteId,
  title: 'About us',
  slug: 'about',
  layout: data,
  ssr: true,
})
await editor.publishPage(saved.id)
await editor.unpublishPage(saved.id)
const translated = await editor.translatePage(saved.id, 'fa')
```

`savePageLayout` accepts a Puck `Data` object, a plain layout object, or a JSON
string. Nested slot blocks are normalized and `schemaVersion` is stamped
(default `3`).

## Structure

```text
app/
  layout.tsx           # minimal static HTML shell + global CSS
  page.tsx             # loads <SiteApp />
  globals.css          # design tokens + block styles
components/
  SiteApp.tsx          # runtime app: History routing, live GraphQL data, theme/nav/blog
  puck-config.tsx      # Puck block renderers matching the admin Page Builder
lib/
  kaizengo/
    index.ts           # SDK exports
    client.ts          # public content API + request/query/staffQuery helpers
    auth.ts            # session auth integration
    editor.ts          # page editing + Puck state saving
    helpers.ts         # Puck/layout, theme, SEO, date helpers
    types.ts           # SDK types
    errors.ts          # typed SDK errors
    react.tsx          # optional useKaizenGoAuth hook
```

`SiteApp` handles:

- clean URL routing with `history.pushState` + `popstate` (no hash routes)
- internal link interception (including links rendered inside Puck RichText/CTA)
- runtime fetch of site config, page layouts, posts, categories/tags, navigation
- theme CSS variables, favicon, document title/description
- 404 state when a path is not published

## Customizing

- **Add a block**: add it in the admin page builder (`apps/website/ui/PageBuilder.tsx`) and mirror the component name/props in `components/puck-config.tsx`; style it in `app/globals.css`. Existing pages render it automatically at runtime — no page-definition rebuild is needed (but rebuild once to ship the new frontend component code).
- **Add a route**: backend pages use `/<path>` automatically; backend posts use `/blog/<slug>`. Add custom static routes in `app/` only for app-specific screens, fetching data from the SDK in the client.
- **Use the editor output directly**: layouts are stored as Puck data (`root` + `content` + optional `zones`); `toPuckData` normalizes older `{ content }` layouts before passing them to `<Render>`.
