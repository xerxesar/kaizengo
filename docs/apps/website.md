# Website app & hosted frontends

`apps/website` is KaizenGo's built-in multi-site CMS and website host. It is bundled, `autoInstall: true`, and mounts at `/app/website` in the shell. It manages sites, localized pages, structured posts/entries, taxonomies, redirects and published snapshots, and serves either uploaded static builds or proxied frontends.

The central [storage app](storage.md) provides S3/SeaweedFS object storage for apps. Site logo/favicon and content-entry cover image pickers upload public files to it (`app: website`) and store `/api/storage/public/<id>` URLs; page-builder and rich-text image fields still accept URLs.

## Source layout

`apps/website/` lives in this repository:

```text
apps/website/
  app.yaml         # models, queries, commands, views, menus, ACL
  module.go        # routes: /s/<siteSlug>/*, staff APIs, public APIs
  public.go        # published-only REST API, domain/slug resolution, GraphQL
  dist.go          # dist upload/extract/serve, proxy mode, SPA fallback
  publish.go       # publishContent / unpublishContent commands
  records.go       # record/time/json helpers
  seed.go          # starter site/content; legacy starter content
  seed_apply.go    # applies public/kaizen-seed.json (options, taxonomy, pages, posts)
  seed_reload.go   # staff seed reload + dev-mode seed fetching
  translations.go  # translatePage / translateContentEntry commands
  gql.go           # staff GraphQL helpers and sites/pages/entries API
  ui/              # WordPress-style content manager + sites manager
  views/           # WebsiteSites / WebsiteContent page entrypoints
  locale/          # en/fa .po catalogs + template.pot
  boilerplate/     # Minimal Next.js starter kept in this repo
```

The full-featured reference site and the KaizenGo product website are maintained alongside the repo:

| Site | Path | Purpose |
|---|---|---|
| **Boilerplate** | `apps/website/boilerplate/` | Minimal starter: SDK, page builder shell, a few basic blocks and a small seed |
| **Demo** | `~/Projects/kaizengo-websites/demo/` | Full-feature reference site with every Puck block, `KaizenFlow`, example pages, posts and seed |
| **KaizenGo** | `~/Projects/kaizengo-websites/kaizengo/` | KaizenGo product website: Persian-first, English switchable, custom blocks and landing hero animation |

Each Next.js site owns its Puck config/renderer and static export. The platform stores page records and opaque `layout` JSON; it does not bundle Puck or components.

## Backend models

| Model | Role |
|---|---|
| `site` | Per-org website: `name`, unique `slug`, optional `domain`, `rootMode` (public URL at domain root `/` vs `/s/<slug>/`), `title`, `description`, `logo`, `favicon`, `defaultLocale`, `locales`, `active`, `devMode`, `theme` (JSONB), `seoDefaults` (JSONB), `serveMode` (`dist` or `proxy`), `proxyUrl`, `distVersion`, `distUploadedAt` |
| `category` / `tag` | Site-scoped taxonomies: unique slug per site, name/description, active, category parent/sort order |
| `content_type` | Reusable schema definition for structured entries (`schema` JSONB) |
| `content_entry` | Posts/structured content per site + content type + locale: unique `(siteId, locale, slug)`, `translationId`, `data` JSONB, SEO, cover image, featured flag, category/tag relations, status lifecycle (`draft`, `in_review`, `approved`, `scheduled`, `published`, `archived`), publish/expiry dates, readonly author + stored `authorName` |
| `page` | Page inventory per site + locale: unique `(siteId, locale, slug)`, `translationId`, `layout` JSONB, excerpt, SEO, `showInNav`, `sortOrder`, `ssr`, status, readonly author + `authorName`, publish dates |
| `published_content` | Immutable published snapshot read by the public API. Includes content, SEO, author, taxonomy snapshots, cover, featured, nav fields, locale and `translationId` |
| `redirect` | Per-site `fromPath` → `toPath` redirects with status code and active flag |

`translationId` groups locale variants of the same page or entry. `published_content.translations` is populated from active published snapshots sharing that id. `translatePage` / `translateContentEntry` copy a page/entry into another locale as a draft.

### Seed translation linking

`public/kaizen-seed.json` lists pages and posts per locale with the same `slug`. During seed application (`seed_apply.go`), records with the same slug share one canonical `translationId` (derived from the first existing row or the first created record), and that id is written before publishing. This lets the language switcher jump between translations of the same page/post. Seed updates are idempotent by natural key but do **not** delete stale records that are no longer present in the seed; clean old pages/posts manually when a seed removes them.

## Staff UI

### Sites

The **Sites** panel (`/app/website`) manages one or more sites per org:

- Create/edit/delete sites, slug/domain, default locale and locales list, title/description, logo/favicon, active flag.
- Theme tokens (primary/surface/text/border colors, radius, fonts, max width, footer HTML) and SEO defaults; stored as JSONB and applied by frontends.
- **Serving** section:
  - **Serve at domain root (`/`)**: `rootMode` toggle. When enabled with a `domain`, public links (View site, previews, page builder, sitemap) use `https://<domain>/...`; otherwise the canonical base stays `/s/<slug>/`. Root-built Next.js dists also work under `/s/<slug>/` on the platform for preview because the platform rewrites asset prefixes and injects the runtime base path.
  - `dist`: upload a `.zip` build (100 MB compressed / 256 MB unpacked), delete/replace it, view `distVersion` and upload time. Upload dialog can seed from `public/kaizen-seed.json`.
  - `proxy`: forward `/s/<siteSlug>/...` to `proxyUrl` (for example a Next.js Node server running at `http://localhost:3000`).
- **Reload seed** (`POST /api/website/sites/{siteId}/seed`, staff session + ACL): re-applies `public/kaizen-seed.json` from the uploaded dist, or from `<proxyUrl>/s/<slug>/kaizen-seed.json` in proxy mode.
- **Dev mode**: when enabled, every public site load re-applies the seed automatically. Useful while editing local seed files; disable for production.

### Content

The **Content** panel (`/app/website/content` or via Website → Content) provides a WordPress-style workspace:

- Sidebar for Dashboard, Pages, Posts/Entries, Categories, Tags, Content types; site switcher, search, filters, status badges and publish/unpublish controls.
- **Page editor**: title, slug, locale, excerpt, SEO, nav sorting/visibility, SSR flag, readonly author, and an **Open page builder** link to the site frontend's `/s/<slug>/edit/?page=<id>` (or `/edit/?page=<id>` in root mode).
- **Post/entry editor**: content type, title, slug, locale, excerpt, HTML body, cover image URL, featured flag, categories/tags, SEO, readonly author.
- **Content type editor**: name, title, description, active, schema JSON.
- **Category/tag managers**: create/edit/delete per site with slug, description, active and sort.

## Hosting and deployment

Serving modes (`dist` upload on `/s/<siteSlug>/`, proxy mode, and root-domain static export behind nginx) are documented in **[Website hosting](../operations/website-hosting.md)**. Frontend environment variables live in the **[Environment reference](../reference/environment.md#frontend-and-nextjs)**.

## Public content API

Published-only, outside session auth (`engine.WithInternal`), drafts never exposed:

```text
GET /api/website/public/resolve?host=<hostname>   # domain match, then slug fallback
GET /api/website/public/resolve?slug=<site-slug>
GET /api/website/public/sites/{siteSlug}
GET /api/website/public/sites/{siteSlug}/pages?locale=
GET /api/website/public/sites/{siteSlug}/pages/{slug}?locale=
GET /api/website/public/sites/{siteSlug}/content?path=&locale=
GET /api/website/public/sites/{siteSlug}/entries?locale=&category=&tag=&featured=&q=
GET /api/website/public/sites/{siteSlug}/posts        # alias of /entries
GET /api/website/public/sites/{siteSlug}/categories?locale=
GET /api/website/public/sites/{siteSlug}/tags?locale=
GET /api/website/public/sites/{siteSlug}/navigation?locale=
GET /api/website/public/sites/{siteSlug}/sitemap
GET /api/website/public/sites/{siteSlug}/robots
POST /api/website/public/sites/{siteSlug}/graphql
```

GraphQL queries: `site`, `navigation(locale)`, `pages(locale)`, `page(slug, locale)`, `content(path, locale)`, `posts(locale, category, tag, featured, q)`, `post(slug, locale)`, `categories(locale)`, `tags(locale)`. The `site` payload includes `rootMode` and computed `basePath` (`/` in root mode or `/s/<slug>`), alongside `slug`, `domain`, locales, theme and SEO defaults. Content/entry payloads include `translations { locale path title kind }`.

Staff dist endpoints:

```text
POST   /api/website/sites/{siteId}/dist    # multipart "file" (.zip), optional "seed=true"
DELETE /api/website/sites/{siteId}/dist
POST   /api/website/sites/{siteId}/seed    # reload seed
```

## Seed file (`public/kaizen-seed.json`)

Every Next.js site ships `public/kaizen-seed.json`; static export copies it to `out/kaizen-seed.json`. Schema (`version: 1`):

- `site`: options shown in the site form — `title`, `description`, `logo`, `favicon`, `defaultLocale`, `locales`, `active`, `domain`, `rootMode`, `theme`, `seoDefaults`
- `contentTypes`: `name`, `title`, `description`, `active`, `schema`
- `categories` / `tags`: `slug`, `name`, `description`, `sortOrder`/`active`
- `pages`: `slug`, `title`, `locale`, `excerpt`, `status`, `showInNav`, `sortOrder`, `ssr`, `parentSlug`, `seo`, `layout` (Puck JSON); optional `translationId` is derived from matching slugs
- `posts`: `slug`, `title`, `locale`, `type`, `excerpt`, `status`, `featured`, `categories`, `tags`, `seo`, `coverImage`, `body` (HTML string) or `data`
- `redirects`: `fromPath`, `toPath`, `statusCode`, `active`

Seeding is idempotent by natural key. In dev mode, reloading the public site re-fetches/applies the seed without re-uploading. Seed removal does not delete stale database records.

## Next.js site details

Shared architecture (all three sites):

- Backend-independent static export: page/site content is fetched in the browser from the public GraphQL API at runtime; `npm run build` makes no API calls.
- Clean History-API routing (`/s/<siteSlug>/...` by default, or `/...` in root mode) with server/static route fallback.
- Each site owns its Puck editor/config (`app/edit/`, `components/PageEditorApp.tsx`, `components/puck-config.tsx`) and its own `lib/kaizengo/` SDK copy (public API, auth, editor, error types, CSS theme helpers).
- Seed-driven theme tokens become CSS variables via `themeCssVars()`; `SiteApp` applies locale direction (`fa`/`ar`/`he`/`ur` RTL), translation switching, SEO metadata and blog/post rendering.

KaizenGo product website specifics (`~/Projects/kaizengo-websites/kaizengo/`):

- Persian (`fa`) is the default locale with English (`en`) translations linked by `translationId`; static UI copy is localized in `SiteApp`/`ServerPage` and the language switch is a flag-free segmented control.
- Theme: light industrial palette with real KaizenGo monochrome logo/favicon (`public/kaizengo/logo.png`, `favicon.png`) and real product screenshots under `public/kaizengo/screens/`.
- Landing hero uses `HeroNetwork.tsx` (an animated grid-network canvas, recoloured/subdued for the light palette, disabled under `prefers-reduced-motion`) only when the Hero block has `animatedBackground: "true"`; other pages use the static CSS grid hero. Hero text is `user-select: none`.
- Custom blocks live in `components/puck-config.tsx` (for example `KaizenFlow`, `HeroNetwork` integration); the page editor link works under both `/s/<slug>/edit/` and root `/edit/`.
- A root-mode build (`NEXT_PUBLIC_SITE_ROOT=1`) is portable: `siteBasePath()` honors the platform-injected `__KG_BASE_PATH__` when the dist is previewed under `/s/<slug>/`, so the same build works at `/`, `/s/<slug>/`, or another configured base path.

## Next phases

1. Rich text block editor (`KRichText`/Tiptap) and media library wired to the central [storage app](storage.md).
2. Revision/approval workflow, scheduled publishing and expiry jobs.
3. Localization UI, redirects management panel, menus/navigation editor.
4. Search via platform typesense/search and analytics.

## Related

- `apps/website/README.md` — implementation-level notes for the Go app and Next.js projects
- [Website hosting](../operations/website-hosting.md) — dist/proxy serving, root domain, nginx, troubleshooting
- [Apps catalog](index.md) · [Apps system](../guides/apps-system.md)
- [Forms app](forms.md)
- [GraphQL](../guides/graphql.md)
- [Auth](../guides/auth.md) and [ACL](../guides/acl.md)
