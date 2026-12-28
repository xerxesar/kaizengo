import type { Metadata } from 'next'
import { getKaizenGoClient, type Content, type Site } from '@/lib/kaizengo'
import { SiteApp } from '@/components/SiteApp'
import { ServerPage } from '@/components/ServerPage'

type Props = { params: Promise<{ slug: string[] }> }

// Placeholder route emitted for static export builds; runtime content paths are
// resolved by KaizenGo's root-index fallback + SiteApp in static mode.
const STATIC_PLACEHOLDER = '__kaizengo_ssr__'

export async function generateStaticParams() {
  if (process.env.NEXT_OUTPUT === 'standalone') return []
  return [{ slug: [STATIC_PLACEHOLDER] }]
}

function pageTitle(site: Site, content: Content | null): Metadata {
  const seo = (content?.seo ?? {}) as Record<string, unknown>
  const siteSeo = (site.seoDefaults ?? {}) as Record<string, unknown>
  let title = String(seo.title || content?.title || site.title || site.slug)
  const template = String(siteSeo.titleTemplate || '')
  if (template.includes('%s')) title = template.replace('%s', title)
  const description = String(seo.description || content?.excerpt || siteSeo.description || site.description || '')
  return { title, description: description || undefined }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  if (slug.length === 1 && slug[0] === STATIC_PLACEHOLDER) return { title: 'KaizenGo Website' }
  const path = slug.map((seg) => {
    try {
      return decodeURIComponent(seg)
    } catch {
      return seg
    }
  }).join('/')
  const client = getKaizenGoClient()
  const site = await client.getSite()
  const content = await client.getContent(path, site.defaultLocale || undefined)
  return pageTitle(site, content)
}

/**
 * Runtime SSR path (Node server mode). Pages with `ssr` enabled are rendered on
 * the server with Puck's RSC renderer; all other paths fall back to the client
 * runtime shell. The static export build only emits the placeholder route and
 * makes no API calls.
 */
export default async function RuntimePage({ params }: Props) {
  const { slug } = await params
  if (slug.length === 1 && slug[0] === STATIC_PLACEHOLDER) return <div />
  const path = slug.map((seg) => {
    try {
      return decodeURIComponent(seg)
    } catch {
      return seg
    }
  }).join('/')
  const client = getKaizenGoClient()
  const site = await client.getSite()
  const content = await client.getContent(path, site.defaultLocale || undefined)
  if (!content || content.kind !== 'page' || !content.ssr) return <SiteApp />
  return <ServerPage site={site} content={content} />
}
