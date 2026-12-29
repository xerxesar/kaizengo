# KaizenGo Website Boilerplate

A minimal Next.js website starter for KaizenGo. Copy this directory to build a
new website; for a full-featured reference with every block and example page,
see [`../demo`](../demo/README.md), and for the KaizenGo product site see
[`../kaizengo`](../kaizengo/README.md).

What is included:

- **Runtime site shell** (`components/SiteApp.tsx`) — clean History API routes
  over `/s/<siteSlug>/...`, fetches published site, pages, posts, categories,
  tags and navigation live from KaizenGo GraphQL at runtime (no page
  definitions or backend calls at build time).
- **Visual page builder** (`components/PageEditorApp.tsx`, `/edit/?page=<id>`)
  — authenticates with KaizenGo session cookies, lists pages, edits layouts
  with Puck and saves/publishes through the SDK. KaizenGo's Content page editor
  embeds this builder for the site.
- **Simple starter blocks** (`components/puck-config.tsx`) — Section, Columns,
  Spacer, Divider, Heading, Rich text, Image, Hero and CTA. Add your own blocks
  here with render + fields + defaultProps; the editor and public renderer use
  the same config.
- **KaizenGo SDK** (`lib/kaizengo/`) — public content API, auth
  (`client.auth`), page editing and Puck saving (`client.editor`), and API
  helpers (`request`, `query`, `staffQuery`).
- **Seed file** (`public/kaizen-seed.json`) — seeds site options (theme, SEO,
  locales), content types, categories, tags, pages, posts and redirects when
  uploading the built dist and choosing **Upload & seed**.
- **SDK example**:
  ```ts
  import { getKaizenGoClient } from '@/lib/kaizengo'
  const client = getKaizenGoClient()
  const site = await client.getSite()
  const page = await client.getPage('about')
  const user = await client.auth.me()
  await client.editor.savePageLayout(pageId, puckData)
  ```

## Quick start

```bash
cd apps/website/boilerplate
npm install
# start KaizenGo backend on http://localhost:8080 first (e.g. `make dev` in repo root)
NEXT_PUBLIC_SITE_SLUG=my-site npm run dev
# open http://localhost:3000/s/my-site/  (or http://localhost:3000/ redirects in dev)
```

`npm run dev` serves the site under `/s/<slug>/`; opening `/` redirects there in development. Next proxies `/api/*`, `/auth/*`, `/graphql` and `/static/*` to `KAIZENGO_API_URL` (default `http://localhost:8080`), so start the KaizenGo backend alongside the frontend. Use `/s/<slug>/edit/` for the page builder.

`NEXT_PUBLIC_SITE_SLUG` sets `basePath = /s/<slug>` (default `my-site`). Set `NEXT_PUBLIC_SITE_ROOT=1` to build/run at a domain root instead; root builds are portable and also preview under `/s/<slug>/` when uploaded to KaizenGo. In **KaizenGo → Website → Sites → Edit site**, set **Domain** and enable **Serve at domain root (/)** so platform links, previews, page-builder links and sitemap use the domain root. See `docs/operations/website-hosting.md` in the KaizenGo repo for nginx/root deployment details.

## Build and upload

```bash
NEXT_PUBLIC_SITE_SLUG=my-site npm run build
cd out && zip -r ../../../../bin/kaizengo-site.zip .
```

In KaizenGo go to **Website → Sites → Upload website dist (.zip)** and answer
**Upload & seed** to apply `public/kaizen-seed.json` (site options, pages,
posts, categories, tags, redirects). Choose **Upload only** to skip seeding.

## Seed file (`public/kaizen-seed.json`)

Copied to `out/kaizen-seed.json` by the build. Main sections:

- `site` — options shown in the KaizenGo site edit form: `title`, `description`,
  `logo`, `favicon`, `defaultLocale`, `locales`, `active`, `domain`, `rootMode`, `theme`, `seoDefaults`
- `contentTypes`, `categories`, `tags`
- `pages` — `slug`, `title`, `locale`, `excerpt`, `status`, `showInNav`,
  `sortOrder`, `ssr`, `parentSlug`, `seo`, `layout` (Puck JSON)
- `posts` — `slug`, `title`, `locale`, `type`, `excerpt`, `status`, `featured`,
  `categories`, `tags`, `seo`, `body` (HTML) or `data` (raw JSON)
- `redirects` — `fromPath`, `toPath`, `statusCode`, `active`

Seeding is idempotent by natural key (site + locale + slug, etc.).

In the KaizenGo site edit form, **Reload seed** re-applies `public/kaizen-seed.json` from the current build/proxied frontend without re-uploading. Enable **Dev mode** (and save the site) to automatically re-apply the seed every time the public website loads.

## Add a block

1. Add a component entry to `components/puck-config.tsx` with `label`, `fields`,
   `defaultProps` and `render`.
2. Add its name to a category in the same file.
3. Style it in `app/blocks.css` (or add a helper component under
   `components/`).
4. Rebuild and upload; edit pages at `/s/<siteSlug>/edit/`.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SITE_SLUG` | `my-site` | Site slug; sets `basePath = /s/<slug>` by default |
| `NEXT_PUBLIC_SITE_ROOT` | unset | `1`/`true` builds/runs at domain root (no `/s/<slug>` base or root redirect) |
| `NEXT_PUBLIC_BASE_PATH` | derived by Next config | Browser base path used by `siteBasePath()` (`/s/<slug>` or `/`) |
| `NEXT_PUBLIC_KAIZENGO_API_URL` | current origin | Override KaizenGo API origin |
| `NEXT_PUBLIC_KAIZENGO_PLATFORM_URL` | same as API | Optional separate origin for auth/staff GraphQL |
| `KAIZENGO_API_URL` / `KAIZENGO_DEV_API_URL` | `http://localhost:8080` | Server-side / Next dev proxy backend target |

`npm run build` never calls the backend.
