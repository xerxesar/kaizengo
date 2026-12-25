import { useEffect, useMemo, useState } from 'react'
import { t } from './i18n-context'
import { fetchAppMenus } from './menu-client'
import { findMenuByRoute, formScreenFromFormPage, modelFromModelPage } from './menu-route'
import type { NavEntry } from './nav'
import { parseRecordParam, RECORD_PARAM } from './open-record'
import { usePlacement } from './placement'
import type { MenuItem } from './types'

export type AiPageContext = {
  path?: string
  app?: string
  appTitle?: string
  page?: string
  menuLabel?: string
  view?: string
  model?: string
  recordId?: string
  locale?: string
  placement?: {
    companyId?: string
    companyName?: string
    siteId?: string
    siteName?: string
    projectId?: string
    projectName?: string
  }
}

export type ResolvedAiPageContext = {
  context: AiPageContext
  label: string
  loading: boolean
}

function cleanFullPath(routerPath: string): { fullPath: string; pathname: string; recordId: string } {
  const [rawPath, rawQuery = ''] = routerPath.split('?')
  const pathname = rawPath || '/'
  const params = new URLSearchParams(rawQuery)
  const recordId = parseRecordParam(params.get(RECORD_PARAM))?.id ?? ''
  params.delete('db')
  params.delete('debug')
  const query = params.toString()
  const fullPath = `/app${pathname.startsWith('/') ? pathname : `/${pathname}`}${query ? `?${query}` : ''}`
  return { fullPath, pathname, recordId }
}

/**
 * Resolves the workspace page the user came from into a compact, model-readable
 * context block. Used both for the context chip in the AI page and the request
 * body sent to /api/ai/chat.
 */
export function useResolvedAiPageContext(
  routerPath: string,
  apps: NavEntry[],
  enabled = true,
): ResolvedAiPageContext {
  const placement = usePlacement()
  const { fullPath, pathname, recordId } = useMemo(() => cleanFullPath(routerPath), [routerPath])

  const segments = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
  const app = segments[0] ?? ''
  const page = segments.slice(1).join('/')
  const appTitle = apps.find((a) => a.route === app)?.title || app

  const [menus, setMenus] = useState<MenuItem[]>([])
  const [menusLoading, setMenusLoading] = useState(false)

  useEffect(() => {
    if (!app || !enabled) {
      setMenus([])
      setMenusLoading(false)
      return
    }
    let cancelled = false
    setMenusLoading(true)
    fetchAppMenus(app)
      .then((rows) => {
        if (!cancelled) setMenus(rows)
      })
      .catch(() => {
        if (!cancelled) setMenus([])
      })
      .finally(() => {
        if (!cancelled) setMenusLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [app, enabled])

  const context = useMemo<AiPageContext>(() => {
    const selected = menus.length ? findMenuByRoute(menus, page) : null
    const pathModel = modelFromModelPage(page)
    const formScreen = formScreenFromFormPage(page)
    const menuLabel =
      selected?.label?.trim() ||
      (selected?.labelKey ? t(selected.labelKey) : '') ||
      page ||
      appTitle
    const locale =
      (typeof document !== 'undefined' && document.documentElement.lang) ||
      undefined

    const placementCtx = placement.selection
    const hasPlacement = Boolean(
      placementCtx.companyId || placementCtx.siteId || placementCtx.projectId,
    )

    return {
      path: fullPath,
      app: app || undefined,
      appTitle: appTitle || undefined,
      page: page || undefined,
      menuLabel: menuLabel || undefined,
      view: selected?.view?.trim() || formScreen || undefined,
      model: selected?.model?.trim() || pathModel || undefined,
      recordId: recordId || undefined,
      locale,
      placement: hasPlacement
        ? {
            companyId: placementCtx.companyId || undefined,
            companyName: placementCtx.companyId
              ? placement.companyName(placementCtx.companyId)
              : undefined,
            siteId: placementCtx.siteId || undefined,
            siteName: placementCtx.siteId ? placement.siteName(placementCtx.siteId) : undefined,
            projectId: placementCtx.projectId || undefined,
            projectName: placementCtx.projectId
              ? placement.projectName(placementCtx.projectId)
              : undefined,
          }
        : undefined,
    }
  }, [
    app,
    appTitle,
    fullPath,
    page,
    placement.companyName,
    placement.projectName,
    placement.selection,
    placement.siteName,
    recordId,
    menus,
  ])

  const label = [appTitle, context.menuLabel].filter(Boolean).join(' / ') || '/'
  return { context, label, loading: menusLoading }
}
