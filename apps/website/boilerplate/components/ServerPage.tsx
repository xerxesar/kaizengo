import type { CSSProperties } from 'react'
import { Render } from '@puckeditor/core/rsc'
import {
  resolveAssetUrl,
  rewritePuckDataAssets,
  siteBasePath,
  themeCssVars,
  toPuckData,
  type Content,
  type Site,
} from '@/lib/kaizengo'
import { puckConfig } from './puck-config'

const siteSlug = (process.env.NEXT_PUBLIC_SITE_SLUG || 'my-site').trim()
const basePath = siteBasePath(siteSlug)

function pageHref(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  if (!clean || clean === 'home') return `${basePath}/`
  return `${basePath}/${clean.split('/').map(encodeURIComponent).join('/')}`
}

/** Server-rendered page shell for pages with the `ssr` flag enabled (Node runtime mode). */
export function ServerPage({ site, content }: { site: Site; content: Content }) {
  const vars = themeCssVars(site.theme) as CSSProperties
  const theme = (site.theme ?? {}) as Record<string, unknown>
  const footerText = typeof theme.footerText === 'string' ? theme.footerText : ''
  const title = site.title || site.slug
  const nav = site.navigation ?? []
  const data = rewritePuckDataAssets(toPuckData(content.body), siteSlug, basePath)
  const locale = site.defaultLocale || 'en'
  const rtl = ['fa', 'ar', 'he', 'ur'].includes(locale.split('-')[0])
  const dir = rtl ? 'rtl' : 'ltr'
  return (
    <div className="site-shell" lang={locale} dir={dir} style={vars}>
      <script
        dangerouslySetInnerHTML={{
          __html: `document.documentElement.lang=${JSON.stringify(locale)};document.documentElement.dir=${JSON.stringify(dir)};`,
        }}
      />
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href={pageHref('home')}>
            {site.logo ? <img className="brand-logo" src={resolveAssetUrl(site.logo, siteSlug, basePath)} alt={title} /> : <span className="brand-mark">{title.slice(0, 1).toUpperCase()}</span>}
            <span>{title}</span>
          </a>
          <nav className="site-nav">
            {nav.map((item) => (
              <a key={item.path} href={pageHref(item.path)} className={item.path === content.path ? 'active' : ''}>
                {item.title}
              </a>
            ))}
            <a href={`${basePath}/blog`}>Articles</a>
            {content.translations && content.translations.length > 1 ? (
              <span className="language-switch">
                {content.translations.map((tr) => (
                  <a
                    key={tr.locale}
                    href={`${tr.kind === 'entry' ? `${basePath}/blog/${encodeURIComponent(tr.path)}` : pageHref(tr.path)}?lang=${encodeURIComponent(tr.locale)}`}
                    className={tr.locale === locale ? 'active' : ''}
                  >
                    {tr.locale.toUpperCase()}
                  </a>
                ))}
              </span>
            ) : null}
          </nav>
        </div>
      </header>
      <main className="site-main">
        <article className="page-content">
          <Render config={puckConfig} data={data} />
        </article>
      </main>
      <footer className="site-footer">
        <div className="site-footer-inner">
          {footerText ? <div dangerouslySetInnerHTML={{ __html: footerText }} /> : <div>© {new Date().getFullYear()} {title}</div>}
          <div>Powered by KaizenGo Website CMS</div>
        </div>
      </footer>
    </div>
  )
}
