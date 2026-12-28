import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { I18nProvider } from '@/lib/I18nProvider'
import { setI18nLocale, syncDocumentLocale, t } from '@/lib'
import { resolveView } from '@/lib/views/registry'

/**
 * Renders a registered app page without the authenticated shell, for
 * capability-URL flows (e.g. /app/pub/<app>/<View>/<token>). Apps opt in by
 * having a views/*.page.tsx that works without a session; the page itself
 * must authenticate with its own token (never assume a principal exists).
 * `?lang=<locale>` overrides the platform locale for anonymous visitors.
 */
export function PublicViewHost() {
  const params = useParams()
  const app = params.app ?? ''
  const view = params.view ?? ''
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    const lang = new URLSearchParams(window.location.search).get('lang')?.trim()

    if (lang) setI18nLocale(lang)

    syncDocumentLocale()
      .then(({ locale }) => {
        if (cancelled) return
        setI18nLocale(lang || locale)
        setReady(true)
      })
      .catch(() => {
        if (!cancelled) setReady(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (!ready) {
    return (
      <main className="auth-loading">
        <p>{t('shell.loading')}</p>
      </main>
    )
  }

  const ViewComponent = resolveView({ app, view })

  if (!ViewComponent) {
    return (
      <main className="auth-loading">
        <p>{t('shell.app_not_found')}</p>
      </main>
    )
  }

  return (
    <I18nProvider app={app}>
      <ViewComponent />
    </I18nProvider>
  )
}
