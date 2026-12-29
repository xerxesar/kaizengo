'use client'

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { Puck, type Data } from '@puckeditor/core'
import {
  getKaizenGoClient,
  parseJsonMap,
  serializePuckData,
  siteBasePath,
  themeCssVars,
  toPuckData,
  type EditorPage,
  type EditorSite,
} from '@/lib/kaizengo'
import { useKaizenGoAuth } from '@/lib/kaizengo/react'
import { PAGE_TEMPLATES } from './page-templates'
import { puckConfig } from './puck-config'

const siteSlug = (process.env.NEXT_PUBLIC_SITE_SLUG || 'my-site').trim()
const basePath = siteBasePath(siteSlug)

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

function previewHref(page: EditorPage): string {
  const slug = (page.slug || '').replace(/^\/+|\/+$/g, '')
  if (!slug || slug === 'home') return `${basePath}/`
  return `${basePath}/${slug.split('/').map(encodeURIComponent).join('/')}`
}

function LoginScreen({
  onLogin,
}: {
  onLogin: (email: string, password: string) => Promise<void>
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!email.trim() || !password) return
    setBusy(true)
    setError('')
    try {
      await onLogin(email.trim(), password)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="kg-editor-state">
      <form className="kg-editor-login-card" onSubmit={submit}>
        <div className="kg-editor-login-mark" aria-hidden="true">
          K
        </div>
        <h1>KaizenGo page builder</h1>
        <p>Sign in to edit this website&apos;s pages.</p>
        {error ? <div className="kg-editor-alert kg-editor-alert-error">{error}</div> : null}
        <label>
          <span>Email</span>
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@kaizengo.local"
            required
          />
        </label>
        <label>
          <span>Password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        <button type="submit" disabled={busy || !email.trim() || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}

export function PageEditorApp() {
  const client = useMemo(() => getKaizenGoClient(), [])
  const auth = useKaizenGoAuth(client)
  const [queryReady, setQueryReady] = useState(false)
  const [pageId, setPageId] = useState('')
  const [loadState, setLoadState] = useState<LoadState>('idle')
  const [loadError, setLoadError] = useState('')
  const [site, setSite] = useState<EditorSite | null>(null)
  const [pages, setPages] = useState<EditorPage[]>([])
  const [page, setPage] = useState<EditorPage | null>(null)
  const [data, setData] = useState<Data>(() => ({ root: { props: {} }, content: [] }) as unknown as Data)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [templateId, setTemplateId] = useState('')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    setPageId(params.get('page') || '')
    setQueryReady(true)
  }, [])

  useEffect(() => {
    if (!queryReady || !auth.user) return
    let cancelled = false
    const load = async () => {
      setLoadState('loading')
      setLoadError('')
      setError('')
      setNotice('')
      try {
        if (!pageId) {
          const loadedSite = await client.editor.getSiteBySlug(siteSlug)
          if (!loadedSite) throw new Error(`Website site "${siteSlug}" was not found in KaizenGo.`)
          const loadedPages = await client.editor.listPages({ siteId: loadedSite.id })
          if (cancelled) return
          setSite(loadedSite)
          setPages(loadedPages)
          setPage(null)
          setLoadState('ready')
          return
        }
        const loadedPage = await client.editor.getPage(pageId)
        if (!loadedPage) throw new Error('This page was not found in KaizenGo.')
        const [loadedSite, loadedPages] = await Promise.all([
          client.editor.getSite(loadedPage.siteId),
          client.editor.listPages({ siteId: loadedPage.siteId }),
        ])
        if (cancelled) return
        setSite(loadedSite)
        setPages(loadedPages)
        setPage(loadedPage)
        setData(toPuckData(loadedPage.layout) as unknown as Data)
        setDirty(false)
        setLoadState('ready')
      } catch (err) {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : String(err))
        setLoadState('error')
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [auth.user, client, pageId, queryReady])

  const onChange = useCallback((next: Data) => {
    setData(next)
    setDirty(true)
    setNotice('')
    setError('')
  }, [])

  const savePage = useCallback(
    async (nextData: Data) => {
      if (!page) return
      setSaving(true)
      setError('')
      setNotice('')
      try {
        const wasPublished = page.status === 'published'
        const saved = await client.editor.savePageLayout(page.id, nextData)
        if (!wasPublished) {
          await client.editor.publishPage(page.id)
        }
        setPage({
          ...page,
          ...saved,
          layout: saved.layout ?? serializePuckData(nextData),
          status: 'published',
          publishedAt: wasPublished ? (saved.publishedAt ?? page.publishedAt) : new Date().toISOString(),
        })
        setData(nextData)
        setDirty(false)
        setNotice(wasPublished ? 'Saved — public page updated.' : 'Published.')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setSaving(false)
      }
    },
    [client, page],
  )

  const onPublish = useCallback(
    (next: Data) => {
      setData(next)
      setDirty(true)
      void savePage(next)
    },
    [savePage],
  )

  const applyTemplate = () => {
    const template = PAGE_TEMPLATES.find((item) => item.id === templateId)
    if (!template) return
    setData(template.build())
    setDirty(true)
    setNotice(`Loaded "${template.label}" template. Save to apply it to this page.`)
    setError('')
  }

  useEffect(() => {
    if (!dirty) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  const cssVars = useMemo(
    () => (site?.theme ? (themeCssVars(parseJsonMap(site.theme)) as CSSProperties) : undefined),
    [site?.theme],
  )

  if (auth.loading) {
    return (
      <div className="kg-editor-state">
        <div className="kg-editor-loading">Checking KaizenGo session…</div>
      </div>
    )
  }

  if (!auth.user) {
    return (
      <div className="kg-editor-shell" style={cssVars}>
        <LoginScreen onLogin={async (email, password) => void (await auth.login(email, password))} />
      </div>
    )
  }

  const backHref = page
    ? `${client.platformUrl || ''}/app/website/content/pages/${encodeURIComponent(page.id)}${page.siteId ? `?site=${encodeURIComponent(page.siteId)}` : ''}`
    : ''

  if (!queryReady || loadState === 'loading' || loadState === 'idle') {
    return (
      <div className="kg-editor-shell" style={cssVars}>
        <div className="kg-editor-state">
          <div className="kg-editor-loading">Loading page…</div>
        </div>
      </div>
    )
  }

  if (loadState === 'error') {
    return (
      <div className="kg-editor-shell" style={cssVars}>
        <div className="kg-editor-state">
          <div className="kg-editor-message-card">
            <h1>Could not open the page builder</h1>
            <p>{loadError}</p>
            <div className="kg-editor-message-actions">
              <a className="kg-editor-btn kg-editor-btn-primary" href={`${basePath}/edit/`}>
                Choose a page
              </a>
              {backHref ? (
                <a className="kg-editor-btn" href={backHref}>
                  Back to content
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!pageId) {
    return (
      <div className="kg-editor-shell" style={cssVars}>
        <div className="kg-editor-state kg-editor-chooser-state">
          <div className="kg-editor-chooser">
            <div className="kg-editor-chooser-head">
              <div>
                <p className="kg-editor-eyebrow">KaizenGo</p>
                <h1>Page builder</h1>
                <p>
                  {site?.title || site?.name || siteSlug} — choose a page to edit. Components come from this
                  website&apos;s boilerplate.
                </p>
              </div>
              <a className="kg-editor-btn" href={`${client.platformUrl || ''}/app/website/content${site?.id ? `?site=${encodeURIComponent(site.id)}` : ''}`}>
                Back to content
              </a>
            </div>
            {pages.length === 0 ? (
              <p className="kg-editor-empty">No pages found for this site. Create a page in KaizenGo first.</p>
            ) : (
              <ul className="kg-editor-page-list">
                {pages.map((item) => (
                  <li key={item.id}>
                    <a href={`${basePath}/edit/?page=${encodeURIComponent(item.id)}`}>
                      <span>
                        <strong>{item.title || item.slug}</strong>
                        <small>
                          /{item.slug} · {item.locale || 'en'}
                        </small>
                      </span>
                      <span className={`kg-editor-status kg-editor-status-${item.status}`}>{item.status}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (!page) return null

  return (
    <div className="kg-editor-shell" style={cssVars}>
      <header className="kg-editor-toolbar">
        <div className="kg-editor-toolbar-left">
          <a className="kg-editor-back" href={backHref}>
            ← Content
          </a>
          <div className="kg-editor-title">
            <strong>{page.title || page.slug}</strong>
            <span>
              /{page.slug} · {page.locale || 'en'} ·{' '}
              <span className={`kg-editor-status kg-editor-status-${page.status}`}>{page.status}</span>
            </span>
          </div>
        </div>
        <div className="kg-editor-toolbar-right">
          <select
            className="kg-editor-select"
            aria-label="Start from template"
            value={templateId}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            <option value="">Templates…</option>
            {PAGE_TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>
                {template.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="kg-editor-btn"
            disabled={!templateId || saving}
            onClick={applyTemplate}
          >
            Apply template
          </button>
          <a className="kg-editor-btn" href={previewHref(page)} target="_blank" rel="noreferrer">
            Preview ↗
          </a>
          {dirty ? <span className="kg-editor-unsaved">Unsaved changes</span> : null}
          <button
            type="button"
            className="kg-editor-btn kg-editor-btn-primary"
            disabled={saving || !dirty}
            onClick={() => void savePage(data)}
          >
            {saving ? 'Saving…' : page.status === 'published' ? 'Save changes' : 'Save & publish'}
          </button>
        </div>
      </header>

      {notice ? <div className="kg-editor-alert kg-editor-alert-success">{notice}</div> : null}
      {error ? <div className="kg-editor-alert kg-editor-alert-error">{error}</div> : null}

      <div className="kg-editor-puck">
        <Puck
          config={puckConfig}
          data={data}
          onChange={onChange}
          onPublish={onPublish}
          overrides={{ headerActions: () => <></> }}
          headerTitle={page.title || 'Page builder'}
          height="100%"
        />
      </div>
    </div>
  )
}
