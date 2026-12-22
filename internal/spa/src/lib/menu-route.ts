import type { MouseEvent as ReactMouseEvent } from 'react'
import type { MenuItem } from './types'
import { flattenMenuItems, firstMenuLeaf } from './menu'
import { isPlainLeftClick, wantsNewTab, type NavClick } from './nav-click'

export type { NavClick } from './nav-click'
export { isPlainLeftClick, wantsNewTab } from './nav-click'

const APP_BASE = '/app'

/** Default shell landing: Home app (`apps/home`). */
export const HOME_APP = 'home'
export const HOME_PAGE = 'home'

/** Full browser path, e.g. `/app/home/home`. */
export function homeAppPath(): string {
  return menuPagePath(HOME_APP, HOME_PAGE)
}

/** Path under the React Router basename (`/app`), e.g. `/home/home`. */
export function homeShellPath(): string {
  return `/${HOME_APP}/${HOME_PAGE}`
}

/** Path segment used for a leaf menu item (`route`, else `id`). */
export function menuRouteOf(item: Pick<MenuItem, 'route' | 'id'>): string {
  const route = (item.route || item.id || '').trim()
  return route.replace(/^\/+|\/+$/g, '')
}

/** `/app/{app}` */
export function appPath(app: string): string {
  const name = app.trim().replace(/^\/+|\/+$/g, '')
  return name ? `${APP_BASE}/${name}` : `${APP_BASE}/`
}

/** `/app/{app}/{page}` */
export function menuPagePath(app: string, page: string): string {
  const base = appPath(app).replace(/\/$/, '')
  const seg = page.trim().replace(/^\/+|\/+$/g, '')
  return seg ? `${base}/${seg}` : base
}

const MODEL_ROUTE_PREFIX = '_models'
const FORM_ROUTE_PREFIX = '_forms'

/** Generic default view route for a model without a dedicated menu screen. */
export function modelScreenPath(app: string, model: string): string {
  const name = model.trim()
  return menuPagePath(app, `${MODEL_ROUTE_PREFIX}/${encodeURIComponent(name)}`)
}

/** Returns the model name from a generic `_models/{model}` page, or ''. */
export function modelFromModelPage(page: string): string {
  const clean = page.trim().replace(/^\/+|\/+$/g, '')
  const prefix = `${MODEL_ROUTE_PREFIX}/`
  if (!clean.startsWith(prefix)) return ''
  const raw = clean.slice(prefix.length)
  if (!raw || raw.includes('/')) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** Page route for a spec form screen (create or edit), without a menu entry. */
export function modelFormScreenPath(app: string, screen: string): string {
  const name = screen.trim()
  return menuPagePath(app, `${FORM_ROUTE_PREFIX}/${encodeURIComponent(name)}`)
}

/** Returns the form screen name from a generic `_forms/{screen}` page, or ''. */
export function formScreenFromFormPage(page: string): string {
  const clean = page.trim().replace(/^\/+|\/+$/g, '')
  const prefix = `${FORM_ROUTE_PREFIX}/`
  if (!clean.startsWith(prefix)) return ''
  const raw = clean.slice(prefix.length)
  if (!raw || raw.includes('/')) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function menuItemHref(app: string, item: MenuItem): string {
  return menuPagePath(app, menuRouteOf(item))
}

/** First path segment after `/app/` (the mounted app). */
export function currentAppRoute(pathname = window.location.pathname): string {
  const path = pathname.replace(/\/+$/, '')
  const m = path.match(/^\/app\/([^/]+)/)
  return m?.[1] ?? ''
}

/** Remaining path after `/app/{app}/` (in-app page). */
export function currentMenuPage(pathname = window.location.pathname): string {
  const path = pathname.replace(/\/+$/, '')
  const m = path.match(/^\/app\/[^/]+\/(.+)$/)
  return m?.[1] ?? ''
}

/** First menu leaf whose `view` matches a screen name (e.g. GreetingForm). */
export function findMenuByView(items: MenuItem[], viewName: string): MenuItem | null {
  const want = viewName.trim()
  if (!want) return null
  for (const leaf of flattenMenuItems(items)) {
    if (leaf.view?.trim() === want) return leaf
  }
  return null
}

export function formScreenFromCatalogView(formView?: string): string | undefined {
  const name = formView?.trim()
  if (!name) return undefined
  const dot = name.indexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

export function findMenuByRoute(items: MenuItem[], page: string): MenuItem | null {
  const want = page.trim().replace(/^\/+|\/+$/g, '')
  if (!want) return null
  let nested: MenuItem | null = null
  let nestedLen = -1
  for (const leaf of flattenMenuItems(items)) {
    const route = menuRouteOf(leaf)
    if (route === want || leaf.id === want || (leaf.view != null && leaf.view === want)) return leaf
    // `/appman/apps/purchasing` stays on the Apps leaf instead of snapping back to the list.
    if (route && want.startsWith(route + '/') && route.length > nestedLen) {
      nested = leaf
      nestedLen = route.length
    }
  }
  return nested
}

/** Resolve active leaf from URL, or first leaf when page is empty. */
export function resolveMenuSelection(items: MenuItem[], page = currentMenuPage()): MenuItem | null {
  if (!items.length) return null
  if (page) {
    return findMenuByRoute(items, page) ?? firstMenuLeaf(items) ?? null
  }
  return firstMenuLeaf(items) ?? null
}

export type NavigateAppOptions = {
  /** Keep the full current `?search` (default: only durable prefs like db/debug). */
  keepSearch?: boolean
}

/** In-app path with durable prefs (`db`, `debug`) when the path has no query of its own. */
export function resolveAppUrl(path: string, opts?: NavigateAppOptions): string {
  let url = path.startsWith('/') ? path : `${APP_BASE}/${path}`
  if (url.includes('://')) {
    try {
      const parsed = new URL(url)
      url = parsed.pathname + parsed.search + parsed.hash
    } catch {
      /* keep as-is */
    }
  }
  if (!url.includes('?') && !url.includes('#')) {
    if (opts?.keepSearch) {
      url += window.location.search + window.location.hash
    } else {
      const keep = new URLSearchParams()
      const cur = new URLSearchParams(window.location.search)
      for (const key of ['db', 'debug']) {
        const v = cur.get(key)
        if (v != null && v !== '') keep.set(key, v)
      }
      const qs = keep.toString()
      url += (qs ? `?${qs}` : '') + window.location.hash
    }
  }
  return url
}

/**
 * Same-tab shell navigation, or a new tab when the click used a modifier.
 */
export function activateAppPath(path: string, event?: NavClick | null, opts?: NavigateAppOptions): void {
  const url = resolveAppUrl(path, opts)
  if (wantsNewTab(event)) {
    window.open(url, '_blank', 'noopener')
    return
  }
  navigateApp(url, false, opts)
}

/** `<a href>` click: modified clicks keep native new-tab behavior. */
export function onSpaLinkClick(event: ReactMouseEvent<HTMLAnchorElement>): void {
  if (event.defaultPrevented || !isPlainLeftClick(event)) return
  event.preventDefault()
  const href = event.currentTarget.getAttribute('href') ?? ''
  if (href) navigateApp(href)
}

/**
 * Navigate within the shell without a full reload.
 * Updates history and notifies listeners (shell + LayoutMenu).
 */
export function navigateApp(path: string, replace = false, opts?: NavigateAppOptions): void {
  const url = resolveAppUrl(path, opts)
  const current = window.location.pathname + window.location.search + window.location.hash
  if (url === current) return
  const nextApp = url.match(/^\/app\/([^/?#]+)/)?.[1] ?? ''
  const here = currentAppRoute()
  // pushState does not change the shell's app param. A different app needs a real navigation.
  if (nextApp && here && nextApp !== here) {
    window.location.assign(url)
    return
  }
  if (replace) history.replaceState(history.state, '', url)
  else history.pushState(history.state, '', url)
  window.dispatchEvent(new PopStateEvent('popstate'))
  window.dispatchEvent(new CustomEvent('kaizengo:location'))
}
