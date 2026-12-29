# Website hosting and deployment

How KaizenGo serves websites built with the [Website app](../apps/website.md): uploaded static builds on the platform port, proxied frontends, and root-domain static exports behind nginx.

## Platform dist hosting (`/s/<siteSlug>/`)

When `serveMode=dist`, the platform serves the uploaded static build on its own port:

```text
GET /s/<siteSlug>/               # uploaded site dist (index.html or clean route)
GET /s/<siteSlug>/<asset-path>   # static asset from the dist
GET /s/<siteSlug>/<route>        # clean-route index.html; published CMS routes fall back to index.html, unknown paths return 404.html with status 404
```

`/s/<siteSlug>` redirects to `/s/<siteSlug>/` so relative asset URLs resolve inside the base path. Dist files live under `WEBSITE_DIST_DIR` (default `.kaizengo/website/dist/<org>/<site>/`). Zip-slip checks and single-top-level-folder normalization are applied.

Uploads are staff-only (session + ACL), limited to **100 MB compressed / 256 MB unpacked**, and tracked on the site as `distVersion` / `distUploadedAt`. A zip may contain `index.html` at the root or inside one top-level folder.

Next.js sites built for this mode use `basePath: /s/<siteSlug>` (the default) and link via that base. **Root-built dists are portable for preview**: when an uploaded build references root `/_next/...` assets and the site is not in root mode, the platform serves them under `/s/<siteSlug>/_next/...`, rewrites text assets, and injects the runtime base path. When **Serve at domain root (/)** (`rootMode`) is enabled, the platform keeps root `/_next/...` and asset URLs untouched (no `/s/<siteSlug>` rewrite or base-path injection) so domain-root deployments load them directly.

Dist responses set cache headers per file type: hashed `/_next/static/*` assets are `public, max-age=31536000, immutable`, images/fonts are cached for 30 days, other JS/CSS for 7 days, JSON/XML/TXT for 1 hour, and HTML is `no-cache`. Missing paths serve the dist's `404.html` with HTTP `404` unless the path resolves to a published CMS page/entry (which still gets the runtime shell fallback). When the request reaches HTTPS (TLS or `X-Forwarded-Proto: https`), the platform also sends `Strict-Transport-Security`.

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
- The browser config sets `NEXT_PUBLIC_BASE_PATH=/`; `siteBasePath()` in `lib/kaizengo/helpers.ts` resolves it to `''` at the root and, when the dist is previewed under `/s/<siteSlug>/`, uses the platform-injected `window.__KG_BASE_PATH__` instead.
- `resolveAssetUrl()`, `rewritePuckDataAssets()`, and `rewriteHtmlAssetUrls()` rewrite legacy seed/theme asset URLs beginning `/s/<slug>/` to the runtime base path; the page builder and post cover images continue working from the same seed file.
- Output `out/index.html` references `/_next/...` at the domain root; public assets live at `/kaizengo/...` under the static root. The platform rewrites those prefixes when serving the same root build under `/s/<siteSlug>/`.

### Root mode in the Website edit form

In **Website → Sites → Edit site**, the **Serving** section has **Serve at domain root (/)** (`rootMode`). Set it together with the site **Domain** so platform links use the canonical root URL:

- **View site**, content previews, and **Open page builder** use `https://<domain>/...` and `/edit/?page=...` when `rootMode` is enabled with a domain.
- Otherwise they use the platform `/s/<siteSlug>/...` paths.
- The public site config (REST and GraphQL `site`) reports `rootMode` and computed `basePath` (`/` or `/s/<siteSlug>`).
- The sitemap uses the domain + root/base path. The uploaded root build remains previewable at `/s/<siteSlug>/` on the platform.

The form option controls canonical routing and links; the Next.js build still needs `NEXT_PUBLIC_SITE_ROOT=1` so its own asset URLs are generated at the root.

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
location /_next/static/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
location /kaizengo/ {
    add_header Cache-Control "public, max-age=2592000";
}
location / {
    try_files $uri $uri/ =404;
}
error_page 404 /404.html;
location = /404.html {
    internal;
}
```

Replace `http://127.0.0.1:8080` with the reachable KaizenGo backend origin. If the site is served by a Next standalone/proxy server instead of nginx static files, the Next rewrites already proxy `/api`, `/auth`, `/graphql`, `/static` to `KAIZENGO_API_URL`.

For a TLS front end, enable HTTP/2 (`listen 443 ssl; http2 on;`) and send HSTS (`add_header Strict-Transport-Security "max-age=31536000" always;`). `robots.txt`, `sitemap.xml`, `favicon.ico` and `icon.png` are emitted by the site build itself. Domain email SPF (`v=spf1 ...` TXT record) is managed at the DNS provider, not by the app.

## Deployment checklist

1. Build the frontend. Prefer one root build with `NEXT_PUBLIC_SITE_ROOT=1`; it works at `/` on the domain and at `/s/<siteSlug>/` on the platform preview.
2. Upload `out/` as a `.zip` in **Website → Sites → Upload website dist** and optionally seed from `public/kaizen-seed.json`.
3. In **Edit site**, set **Domain** and enable **Serve at domain root (/)** for a root deployment.
4. Verify the public API and static assets resolve on both the domain root and the platform `/s/<siteSlug>/` preview.
5. For a custom root domain, reverse-proxy `/api/`, `/auth/`, `/graphql`, and `/static/` to the KaizenGo backend; serve static files with real `404.html` status and cache headers as shown above.
6. Disable **Dev mode** in production so public loads do not re-apply the seed.

## Environment variables

Website serving and Next.js frontend variables are centralized in the [Environment reference](../reference/environment.md#frontend-and-nextjs). The backend uses `WEBSITE_DIST_DIR` for uploaded dist storage.

## Troubleshooting root deployments

| Symptom | Cause / fix |
|---|---|
| `https://example.com/` redirects to `/s/kaizengo` | Built or started without `NEXT_PUBLIC_SITE_ROOT=1`; rebuild/restart with root mode |
| `POST /api/website/public/sites/kaizengo/graphql` returns nginx `405` | nginx is serving the static files without `/api/` reverse proxy; add the proxy block above |
| Images/logo 404 at `/s/kaizengo/...` after moving to root | Rebuild in root mode so runtime asset rewriting is active and assets resolve under `/kaizengo/...` |
| View site / page builder points at `/s/<slug>/` instead of the domain root | Enable **Serve at domain root (/)** and set the site **Domain** in the edit form |
| Root build at `/s/<slug>/` shows unstyled page or 404 assets | Upload the latest dist; platform rewrites root-built `/_next/...` assets for `/s/<slug>/` preview automatically |
| Language switch loads home instead of the same page | Ensure pages/posts share `translationId` (seed auto-linking creates it) |
| Public site shows drafts or stale content | Check publish status and disable Dev mode; seed updates do not publish drafts |

## Related

- [Website app](../apps/website.md) — models, staff UI, public content API, seed schema
- [Environment reference](../reference/environment.md)
- [Apps catalog](../apps/index.md)
- [Auth](../guides/auth.md) and [ACL](../guides/acl.md)
- `apps/website/README.md` — implementation notes
