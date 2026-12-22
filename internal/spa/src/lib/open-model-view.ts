import { fetchAppMenus } from './menu-client'
import {
  activateAppPath,
  findMenuByView,
  formScreenFromCatalogView,
  menuItemHref,
  modelFormScreenPath,
  modelScreenPath,
  type NavClick,
} from './menu-route'
import {
  fetchModelViews,
  formViewForModel,
  type ModelLayoutNode,
  type ModelView,
} from './model-client'
import { queueOpenRecord, withRecordParam } from './open-record'
import type { MenuItem } from './types'

export type ModelRecordLink = {
  app?: string | null
  model?: string | null
  id: string
  label?: string | null
}

export type OpenModelCollectionOptions = {
  app?: string | null
  model?: string | null
  /** Encoded filter domain applied to the target list view. */
  domain?: string | null
  event?: NavClick | null
}

function layoutComponentIds(node: ModelLayoutNode | null | undefined): string[] {
  if (!node) return []
  const out: string[] = []
  if (node.component?.trim()) out.push(node.component.trim())
  for (const child of node.items ?? []) out.push(...layoutComponentIds(child))
  return out
}

type CollectionCandidate = {
  score: number
  menu: MenuItem
}

/**
 * Find a menu-mounted collection screen for a model. Screens that only embed
 * the collection inside a form layout are ignored so callers get the real list.
 */
export function modelCollectionMenu(
  model: string,
  views: ModelView[],
  menus: MenuItem[],
): MenuItem | null {
  const screens = new Map(
    views.filter((view) => view.kind === 'screen').map((view) => [view.name, view]),
  )
  const candidates: CollectionCandidate[] = []
  for (const view of views) {
    if (view.model !== model) continue
    if (!['list', 'collection', 'table'].includes(view.kind)) continue
    const dot = view.name.indexOf('.')
    let screen = ''
    if (dot > 0) {
      screen = view.name.slice(0, dot)
      const screenView = screens.get(screen)
      if (screenView?.layout) {
        const component = view.name.slice(dot + 1)
        const mounted = layoutComponentIds(screenView.layout)
        if (mounted.length > 0 && !mounted.includes(component)) continue
      }
    }
    const menu =
      (screen ? findMenuByView(menus, screen) : null) ??
      findMenuByView(menus, view.name)
    if (!menu) continue
    let score = 0
    if (view.defaultView?.trim() === 'table') score += 100
    else if (view.defaultView?.trim() === 'kanban') score += 20
    else if (!view.defaultView?.trim()) score += 5
    if (dot > 0) score += 10
    if (view.itemForm?.trim()) score += 5
    candidates.push({ score, menu })
  }
  if (!candidates.length) return null
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0].menu
}

function withDomainParam(href: string, domain?: string | null): string {
  const value = domain?.trim()
  if (!value) return href
  const [beforeHash, hash = ''] = href.split('#')
  const join = beforeHash.includes('?') ? '&' : '?'
  return `${beforeHash}${join}${new URLSearchParams({ domain: value }).toString()}${hash ? `#${hash}` : ''}`
}

/** Open the model's default collection view filtered to a related-item domain. */
export function openModelCollection(options: OpenModelCollectionOptions) {
  const app = options.app?.trim() ?? ''
  const model = options.model?.trim() ?? ''
  if (!app || !model) return
  void (async () => {
    const [views, menus] = await Promise.all([fetchModelViews(app), fetchAppMenus(app)])
    const menu = modelCollectionMenu(model, views, menus)
    const base = menu ? menuItemHref(app, menu) : modelScreenPath(app, model)
    const href = withDomainParam(base, options.domain)
    activateAppPath(href, options.event)
  })()
}

/** Open the model's default form screen directly for one record. */
export function openModelRecordForm(link: ModelRecordLink, event?: NavClick) {
  const app = link.app?.trim() ?? ''
  const model = link.model?.trim() ?? ''
  const id = link.id?.trim() ?? ''
  if (!app || !model || !id) return
  const modelRef = `${app}.${model}`
  void (async () => {
    const [views, menus] = await Promise.all([fetchModelViews(app), fetchAppMenus(app)])
    const formView = formViewForModel(views, model)?.name
    const screen = formScreenFromCatalogView(formView)
    const screenPage = screen
      ? views.some((view) => view.kind === 'screen' && view.name === screen)
      : false
    const menu = screen && !screenPage ? findMenuByView(menus, screen) : null
    const base = screenPage && screen
      ? modelFormScreenPath(app, screen)
      : menu
        ? menuItemHref(app, menu)
        : modelScreenPath(app, model)
    const href = withRecordParam(base, modelRef, id)
    queueOpenRecord(modelRef, id, formView, { notify: false })
    activateAppPath(href, event)
  })()
}
