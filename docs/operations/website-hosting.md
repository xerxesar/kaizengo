# Website hosting and deployment

How KaizenGo serves websites built with the [Website app](../apps/website.md): uploaded static builds on the platform port, proxied frontends, and root-domain static exports behind nginx.

## Platform dist hosting (`/s/<siteSlug>/`)

When `serveMode=dist`, the platform serves the uploaded static build on its own port:

```text
GET /s/<siteSlug>/               # uploaded site dist (index.html or clean route)
GET /s/<siteSlug>/<asset-path>   # static asset from the dist
GET /s/<siteSlug>/<route>        # clean-route index.html, then index.html SPA fallback
```

`/s/<siteSlug>` redirects to `/s/<siteSlug>/` so relative asset URLs resolve inside the base path. Dist files live under `WEBSITE_DIST_DIR` (default `.kaizengo/website/dist/<org>/<site>/`). Zip-slip checks and single-top-level-folder normalization are applied.

Uploads are staff-only (session + ACL), limited to **100 MB compressed / 256 MB unpacked**, and tracked on the site as `distVersion` / `distUploadedAt`. A zip may contain `index.html` at the root or inside one top-level folder.

Next.js sites built for this mode use `basePath: /s/<siteSlug>` (the default) and link via that base.

## Proxy mode

With `serveMode=proxy`, the platform forwards `/s/<siteSlug>/...` to the site's `proxyUrl` (for example a Next.js Node server at `http://localhost:3000`), preserving the `/s/<siteSlug>/...` path. The target frontend must run with the same base path.

In local dev (`next dev`) or standalone mode, the Next config proxies `/api/*`, `/auth/*`, `/graphql`, and `/static/*` to `KAIZENGO_API_URL` (default `http://localhost:8080`).

## Root custom domain (`https://example.com/`)

To serve a Next.js site at a domain root, build/run with `NEXT_PUBLIC_SITE_ROOT=1`:

```bash
cd ~/Projects/kaizengo-websites/kaizengo
NEXT_PUBLIC_SITE_ROOT=1 NEXT_PUBLIC_SITE_SLUG=kaizengo npm run build
# dev:
NEXT_PUBLIC_SITE_ROOT=1 NEXT_PUBLIC_SITE_SLUG=kaizengo npm run dev
```

What root mode changes:

- Next config omits `basePath` `/s/<siteSlug>` and removes the `/ -> /s/<siteSlug>/` redirect.
- `skipTrailingSlashRedirect` is enabled so `/api`, `/auth`, `/graphql` requests are not redirected before Next rewrites run.
- The browser config sets `NEXT_PUBLIC_BASE_PATH=/`; `siteBasePath()` in `lib/kaizengo/helpers.ts` resolves it to `''`, so links use `/platform`, `/blog`, etc.
- `resolveAssetUrl()`, `rewritePuckDataAssets()`, and `rewriteHtmlAssetUrls()` rewrite legacy seed/theme asset URLs beginning `/s/<slug>/` to root-relative paths; the page builder and post cover images continue working from the same seed file.
- Output `out/index.html` references `/_next/...` at the domain root; public assets live at `/kaizengo/...` under the static root.

Static `out/` hosting on nginx still needs the backend endpoints proxied on the same origin (otherwise `POST /api/...` returns nginx `405 Method Not Allowed`):

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
location /auth/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
location = /graphql {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
location /static/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
location / {
    try_files $uri $uri/ /index.html;
}
```

Replace `http://127.0.0.1:8080` with the reachable KaizenGo backend origin. If the site is served by a Next standalone/proxy server instead of nginx static files, the Next rewrites already proxy `/api`, `/auth`, `/graphql`, `/static` to `KAIZENGO_API_URL`.

## Deployment checklist

1. Build the frontend, either for `/s/<siteSlug>/` or with `NEXT_PUBLIC_SITE_ROOT=1` for a root domain.
2. Upload `out/` as a `.zip` in **Website → Sites → Upload website dist** and optionally seed from `public/kaizen-seed.json`.
3. Verify the public API and static assets resolve on the same origin.
4. For a custom root domain, reverse-proxy `/api/`, `/auth/`, `/graphql`, and `/static/` to the KaizenGo backend; keep `/` on `try_files $uri $uri/ /index.html`.
5. Disable **Dev mode** in production so public loads do not re-apply the seed.

## Environment variables

Website serving and Next.js frontend variables are centralized in the [Environment reference](../reference/environment.md#frontend-and-nextjs). The backend uses `WEBSITE_DIST_DIR` for uploaded dist storage.

## Troubleshooting root deployments

| Symptom | Cause / fix |
|---|---|
| `https://example.com/` redirects to `/s/kaizengo` | Built or started without `NEXT_PUBLIC_SITE_ROOT=1`; rebuild/restart with root mode |
| `POST /api/website/public/sites/kaizengo/graphql` returns nginx `405` | nginx is serving the static files without `/api/` reverse proxy; add the proxy block above |
| Images/logo 404 at `/s/kaizengo/...` after moving to root | Rebuild in root mode so runtime asset rewriting is active and assets resolve under `/kaizengo/...` |
| Language switch loads home instead of the same page | Ensure pages/posts share `translationId` (seed auto-linking creates it) |
| Public site shows drafts or stale content | Check publish status and disable Dev mode; seed updates do not publish drafts |

## Related

- [Website app](../apps/website.md) — models, staff UI, public content API, seed schema
- [Environment reference](../reference/environment.md)
- [Apps catalog](../apps/index.md)
- [Auth](../guides/auth.md) and [ACL](../guides/acl.md)
- `apps/website/README.md` — implementation notes
