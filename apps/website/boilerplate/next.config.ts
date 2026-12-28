import type { NextConfig } from 'next'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const siteSlug = (process.env.NEXT_PUBLIC_SITE_SLUG || process.env.SITE_SLUG || 'kaizengo').trim()
const standalone = process.env.NEXT_OUTPUT === 'standalone'
const root = dirname(fileURLToPath(import.meta.url))

const nextConfig: NextConfig = {
  basePath: `/s/${siteSlug}`,
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root },
  env: { NEXT_PUBLIC_SITE_SLUG: siteSlug },
  ...(standalone ? {} : { output: 'export' }),
}

export default nextConfig
