import type { NextConfig } from 'next'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const siteSlug = (process.env.NEXT_PUBLIC_SITE_SLUG || process.env.SITE_SLUG || 'my-site').trim()
const standalone = process.env.NEXT_OUTPUT === 'standalone'
const root = dirname(fileURLToPath(import.meta.url))
const siteRoot = /^(1|true|yes)$/i.test(
  (process.env.NEXT_PUBLIC_SITE_ROOT || process.env.SITE_ROOT || '').trim(),
)
const basePath = siteRoot ? '' : `/s/${siteSlug}`

// In local `next dev` (and standalone mode) forward platform calls to the
// KaizenGo server so the browser can use same-origin `/api`, `/auth` and
// `/graphql` exactly like it does when served by KaizenGo at /s/<slug>/.
const proxyBackend = (
  process.env.KAIZENGO_DEV_API_URL ||
  process.env.KAIZENGO_API_URL ||
  'http://localhost:8080'
).replace(/\/+$/, '')
const enableDevProxy = process.env.NODE_ENV !== 'production' || standalone

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  trailingSlash: true,
  // Root-domain deployments proxy /api, /auth, /graphql through this server;
  // don't let trailingSlash redirect those API calls before rewrites run.
  ...(siteRoot ? { skipTrailingSlashRedirect: true } : {}),
  images: { unoptimized: true },
  experimental: { inlineCss: true },
  turbopack: { root },
  env: { NEXT_PUBLIC_SITE_SLUG: siteSlug, NEXT_PUBLIC_BASE_PATH: basePath || '/' },
  ...(standalone ? {} : { output: 'export' }),
  ...(enableDevProxy
    ? {
        async redirects() {
          if (!basePath) return []
          return [{ source: '/', destination: `${basePath}/`, permanent: false, basePath: false }]
        },
        async rewrites() {
          return [
            { source: '/api/:path*', destination: `${proxyBackend}/api/:path*`, basePath: false },
            { source: '/auth/:path*', destination: `${proxyBackend}/auth/:path*`, basePath: false },
            { source: '/graphql', destination: `${proxyBackend}/graphql`, basePath: false },
            { source: '/static/:path*', destination: `${proxyBackend}/static/:path*`, basePath: false },
          ]
        },
      }
    : {}),
}

export default nextConfig
