'use client'

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from 'react'
import { Render } from '@puckeditor/core'
import {
  entryHtml,
  formatDate,
  getKaizenGoClient,
  resolveAssetUrl,
  rewriteHtmlAssetUrls,
  rewritePuckDataAssets,
  siteBasePath,
  themeCssVars,
  toPuckData,
  type Content,
  type Site,
} from '@/lib/kaizengo'
import { puckConfig } from './puck-config'
import { LanguageSwitcher } from './LanguageSwitcher'

const siteSlug = (process.env.NEXT_PUBLIC_SITE_SLUG || 'my-site').trim()
const basePath = siteBasePath(siteSlug)

type View =
  | { name: 'page'; path: string }
  | { name: 'blog' }
  | { name: 'post'; slug: string }

function decodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg)
  } catch {
    return seg
  }
}

function viewFromLocation(): View {
  let pathname = window.location.pathname
  if (pathname.startsWith(basePath)) pathname = pathname.slice(basePath.length)
  const clean = pathname.replace(/^\/+|\/+$/g, '')
  if (!clean) return { name: 'page', path: 'home' }
  const segments = clean.split('/').filter(Boolean).map(decodeSegment)
  if (segments[0] === 'blog') {
    if (segments.length === 1) return { name: 'blog' }
    return { name: 'post', slug: segments.slice(1).join('/') }
  }
  return { name: 'page', path: segments.join('/') }
}

function pageHref(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '')
  if (!clean || clean === 'home') return `${basePath}/`
  return `${basePath}/${clean.split('/').map(encodeURIComponent).join('/')}`
}

function blogHref(): string {
  return `${basePath}/blog`
}

function postHref(slug: string): string {
  return `${basePath}/blog/${slug.split('/').map(encodeURIComponent).join('/')}`
}

function localeStorageKey(): string {
  return `kg-website-locale:${siteSlug}`
}

function applyLocaleDocument(locale: string) {
  const base = locale.split('-')[0]
  const rtl = ['fa', 'ar', 'he', 'ur'].includes(base)
  document.documentElement.lang = locale
  document.documentElement.dir = rtl ? 'rtl' : 'ltr'
}

function setMeta(name: string, content: string) {
  if (!content) return
  let el = document.querySelector(`meta[name="${name}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute('name', name)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function applyPageSeo(content: Content | null, site: Site) {
  if (!content) return
  const seo = (content.seo ?? {}) as Record<string, unknown>
  const siteSeo = (site.seoDefaults ?? {}) as Record<string, unknown>
  let title = String(seo.title || content.title || site.title || site.slug)
  const template = String(siteSeo.titleTemplate || '')
  if (template.includes('%s')) title = template.replace('%s', title)
  document.title = title
  setMeta('description', String(seo.description || content.excerpt || siteSeo.description || site.description || ''))
}

function applyTheme(site: Site) {
  const vars = themeCssVars(site.theme)
  const root = document.documentElement
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value)
  let icon = document.querySelector('link[rel="icon"]')
  if (site.favicon) {
    if (!icon) {
      icon = document.createElement('link')
      icon.setAttribute('rel', 'icon')
      document.head.appendChild(icon)
    }
    icon.setAttribute('href', resolveAssetUrl(site.favicon, siteSlug, basePath))
  }
}

export function SiteApp() {
  const [site, setSite] = useState<Site | null>(null)
  const [siteError, setSiteError] = useState('')
  const [view, setView] = useState<View>({ name: 'page', path: 'home' })
  const [content, setContent] = useState<Content | null>(null)
  const [posts, setPosts] = useState<Content[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')
  const [locale, setLocale] = useState('')

  const defaultLocale = site?.defaultLocale || 'en'
  const activeLocale = locale || defaultLocale

  // Sync client state with the real browser URL (back/forward, direct deep links).
  useEffect(() => {
    const sync = () => setView(viewFromLocation())
    sync()
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])

  // Site config, theme and navigation are fetched at runtime — never at build time.
  useEffect(() => {
    let cancelled = false
    const client = getKaizenGoClient()
    client
      .getSite()
      .then((loaded) => {
        if (cancelled) return
        setSite(loaded)
        applyTheme(loaded)
        document.title = loaded.title || loaded.slug
        const seo = (loaded.seoDefaults ?? {}) as Record<string, unknown>
        setMeta('description', String(seo.description || loaded.description || ''))
        const allowed = loaded.locales.length ? loaded.locales : [loaded.defaultLocale || 'en']
        const params = new URLSearchParams(window.location.search)
        let saved = ''
        try {
          saved = localStorage.getItem(localeStorageKey()) || ''
        } catch {
          /* ignore */
        }
        const candidate = params.get('lang') || saved || loaded.defaultLocale || 'en'
        const chosen = allowed.includes(candidate) ? candidate : (loaded.defaultLocale || allowed[0] || 'en')
        setLocale(chosen)
        applyLocaleDocument(chosen)
      })
      .catch((e: unknown) => {
        if (!cancelled) setSiteError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Load the current route's published content from KaizenGo at runtime.
  useEffect(() => {
    if (!site) return
    let cancelled = false
    setLoading(true)
    setError('')
    setNotFound(false)
    setContent(null)
    setPosts([])
    const client = getKaizenGoClient()
    const run = async () => {
      try {
        if (view.name === 'page') {
          const page = await client.getContent(view.path, activeLocale)
          if (cancelled) return
          if (!page || page.kind !== 'page') {
            setNotFound(true)
            return
          }
          setContent(page)
          applyPageSeo(page, site)
        } else if (view.name === 'blog') {
          const list = await client.listPosts({ locale: activeLocale })
          if (cancelled) return
          setPosts(list)
          document.title = `Articles | ${site.title || site.slug}`
        } else {
          const post = await client.getPost(view.slug, activeLocale)
          if (cancelled) return
          if (!post) {
            setNotFound(true)
            return
          }
          setContent(post)
          applyPageSeo(post, site)
        }
      } catch (e: unknown) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [view, site, activeLocale])

  const navigate = useCallback((href: string) => {
    window.history.pushState({}, '', href)
    setView(viewFromLocation())
    window.scrollTo({ top: 0 })
  }, [])

  const switchLocale = useCallback(
    (next: string) => {
      setLocale(next)
      applyLocaleDocument(next)
      try {
        localStorage.setItem(localeStorageKey(), next)
      } catch {
        /* ignore */
      }
      const translation = (content?.translations ?? []).find(
        (item) => item.locale.toLowerCase() === next.toLowerCase(),
      )
      let targetPath: string | null = null
      if (translation && (view.name === 'page' || view.name === 'post')) {
        targetPath = translation.kind === 'entry' ? postHref(translation.path) : pageHref(translation.path)
      } else if (view.name === 'page') {
        targetPath = pageHref('home')
      } else if (view.name === 'post') {
        targetPath = blogHref()
      }
      if (targetPath) {
        const url = new URL(targetPath, window.location.origin)
        url.searchParams.set('lang', next)
        window.history.pushState({}, '', url.pathname + url.search)
        setView(viewFromLocation())
        window.scrollTo({ top: 0 })
      } else {
        const url = new URL(window.location.href)
        url.searchParams.set('lang', next)
        window.history.replaceState({}, '', url.pathname + url.search)
      }
    },
    [content, view],
  )

  useEffect(() => {
    if (activeLocale) applyLocaleDocument(activeLocale)
  }, [activeLocale])

  // Intercept plain internal link clicks, including links inside Puck rich text.
  useEffect(() => {
    const onClick = (event: globalThis.MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return
      }
      const target = event.target as Element | null
      const anchor = target?.closest?.('a') as HTMLAnchorElement | null
      if (!anchor) return
      if (anchor.target && anchor.target !== '_self') return
      const raw = anchor.getAttribute('href') || ''
      if (!raw) return
      if (raw.startsWith('#')) {
        if (raw.startsWith('#/')) {
          event.preventDefault()
          const clean = raw.slice(2).split('?')[0].replace(/^\/+|\/+$/g, '')
          navigate(pageHref(clean || 'home'))
        }
        return
      }
      if (/^(https?:|mailto:|tel:)/i.test(raw)) {
        try {
          const url = new URL(raw, window.location.origin)
          if (url.origin !== window.location.origin) return
        } catch {
          return
        }
      }
      try {
        const url = new URL(raw, window.location.origin)
        if (url.origin !== window.location.origin) return
        if (!url.pathname.startsWith(basePath)) return
        event.preventDefault()
        navigate(url.pathname + url.search)
      } catch {
        /* let browser handle malformed links */
      }
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [navigate])

  const cssVars = useMemo(() => (site ? (themeCssVars(site.theme) as CSSProperties) : undefined), [site])
  const theme = (site?.theme ?? {}) as Record<string, unknown>
  const footerText = typeof theme.footerText === 'string' ? theme.footerText : ''
  const title = site?.title || site?.slug || siteSlug

  if (!site) {
    return (
      <div className="site-shell">
        <main className="site-main">
          {siteError ? (
            <section className="error-state">
              <h1>Could not load this website</h1>
              <p>{siteError}</p>
            </section>
          ) : (
            <div className="empty-state">Loading…</div>
          )}
        </main>
      </div>
    )
  }

  const navItems = site.navigation ?? []
  const page = view.name === 'page' && content ? content : null
  const post = view.name === 'post' && content ? content : null
  const activePath = view.name === 'page' ? view.path : view.name === 'blog' || view.name === 'post' ? 'blog' : ''

  return (
    <div className="site-shell" style={cssVars}>
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href={pageHref('home')}>
            {site.logo ? (
              <img className="brand-logo" src={resolveAssetUrl(site.logo, siteSlug, basePath)} alt={title} />
            ) : (
              <span className="brand-mark" aria-hidden="true">
                {title.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span>{title}</span>
          </a>
          <nav className="site-nav">
            {navItems.map((item) => (
              <a
                key={item.path}
                href={pageHref(item.path)}
                className={activePath === item.path ? 'active' : ''}
              >
                {item.title}
              </a>
            ))}
            <a href={blogHref()} className={activePath === 'blog' && view.name !== 'page' ? 'active' : ''}>
              Articles
            </a>
            <LanguageSwitcher
              locales={site.locales.length ? site.locales : [activeLocale]}
              currentLocale={activeLocale}
              translations={content?.translations ?? []}
              onSelect={switchLocale}
            />
          </nav>
        </div>
      </header>

      <main className="site-main">
        {loading ? <div className="loading-bar" role="status" aria-label="Loading" /> : null}
        {error ? (
          <section className="error-state">
            <h1>Something went wrong</h1>
            <p>{error}</p>
          </section>
        ) : notFound ? (
          <section className="error-state">
            <h1>Page not found</h1>
            <p>The page you are looking for does not exist or has not been published yet.</p>
            <p>
              <a href={pageHref('home')}>Back to home</a>
            </p>
          </section>
        ) : view.name === 'blog' ? (
          <>
            <header className="page-head">
              <p className="eyebrow">Articles</p>
              <h1>Articles &amp; updates</h1>
              <p>News, guides and notes published from the KaizenGo content panel.</p>
            </header>
            {posts.length === 0 ? (
              <div className="empty-state">
                <p>No published articles yet. Publish a post from the KaizenGo Content panel.</p>
              </div>
            ) : (
              <div className="card-grid">
                {posts.map((item) => (
                  <a key={item.id} href={postHref(item.path)} className="card">
                    {item.coverImage ? (
                      <img
                        src={resolveAssetUrl(item.coverImage, siteSlug, basePath)}
                        alt={item.title}
                        style={{ width: '100%', height: '12rem', objectFit: 'cover', borderRadius: 'calc(var(--radius) * 0.75)' }}
                      />
                    ) : null}
                    <span className="card-date">
                      {formatDate(item.publishedAt, item.locale || 'en')}
                      {item.authorName ? ` · ${item.authorName}` : ''}
                    </span>
                    <h2 className="card-title">{item.title}</h2>
                    {item.excerpt ? <p className="card-excerpt">{item.excerpt}</p> : null}
                    {item.categories.length || item.tags.length ? (
                      <div className="card-meta">
                        {[...item.categories, ...item.tags].map((ref) => (
                          <span key={`${ref.id}-${ref.slug}`}>{ref.name}</span>
                        ))}
                      </div>
                    ) : null}
                    <span className="card-more">Read article →</span>
                  </a>
                ))}
              </div>
            )}
          </>
        ) : post ? (
          <article>
            <a href={blogHref()} className="back-link">
              ← Back to articles
            </a>
            <header className="article-header">
              <div className="article-meta">
                <span>Published</span>
                <span>{formatDate(post.publishedAt, post.locale || 'en')}</span>
                {post.authorName ? <span>· {post.authorName}</span> : null}
              </div>
              <h1>{post.title}</h1>
              {post.excerpt ? <p>{post.excerpt}</p> : null}
              {post.categories.length || post.tags.length ? (
                <div className="card-meta article-tags">
                  {[...post.categories, ...post.tags].map((ref) => (
                    <span key={`${ref.id}-${ref.slug}`}>{ref.name}</span>
                  ))}
                </div>
              ) : null}
            </header>
            <div className="article-body prose" dangerouslySetInnerHTML={{ __html: rewriteHtmlAssetUrls(entryHtml(post), siteSlug, basePath) }} />
          </article>
        ) : page && view.name === 'page' ? (
          <article className="page-content">
            {rewritePuckDataAssets(toPuckData(page.body), siteSlug, basePath).content.length > 0 ? (
              <Render config={puckConfig} data={rewritePuckDataAssets(toPuckData(page.body), siteSlug, basePath)} />
            ) : (
              <p className="empty-state">{page.excerpt || 'This page has no content yet.'}</p>
            )}
          </article>
        ) : null}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          {footerText ? (
            <div dangerouslySetInnerHTML={{ __html: footerText }} />
          ) : (
            <div>© {new Date().getFullYear()} {title}</div>
          )}
          <div>Powered by KaizenGo Website CMS</div>
        </div>
      </footer>
    </div>
  )
}
