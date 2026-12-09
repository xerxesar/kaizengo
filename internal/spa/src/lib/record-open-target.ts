import { resolveFormCatalogView, type KCollectionItemOpen } from '@/components/k/k-collection-click'
import { findMenuByView, formScreenFromCatalogView } from './menu-route'
import type { MenuItem } from './types'
import type { ModelView } from './model-client'

const OPEN_MODES = new Set<KCollectionItemOpen>(['auto', 'inline', 'dialog', 'navigate'])

function parseItemOpen(raw?: string | null): KCollectionItemOpen {
  const v = raw?.trim().toLowerCase() ?? ''
  return OPEN_MODES.has(v as KCollectionItemOpen) ? (v as KCollectionItemOpen) : 'auto'
}

export type RecordOpenTarget = {
  menu: MenuItem
  formView?: string
  itemOpen: KCollectionItemOpen
}

/**
 * Prefer a collection/list screen that declares itemForm (e.g. RequestList.list → menu RequestList),
 * not a standalone “new record” form screen (RequestForm).
 */
export function recordOpenTarget(
  model: string,
  views: ModelView[],
  menus: MenuItem[],
): RecordOpenTarget | null {
  const collections = views.filter(
    (v) =>
      v.model === model &&
      (v.kind === 'list' || v.kind === 'collection' || v.kind === 'table') &&
      v.itemForm?.trim(),
  )
  const score = (v: ModelView) => {
    let s = 0
    if (v.name.includes('.')) s += 10
    const screen = formScreenFromCatalogView(v.name)
    if (screen && findMenuByView(menus, screen)) s += 50
    return s
  }
  const ranked = collections.slice().sort((a, b) => score(b) - score(a))
  for (const list of ranked) {
    const screen = formScreenFromCatalogView(list.name)
    if (!screen) continue
    const menu = findMenuByView(menus, screen)
    if (!menu) continue
    const formView = resolveFormCatalogView(list.itemForm!.trim(), screen, views)
    return {
      menu,
      formView,
      itemOpen: parseItemOpen(list.itemOpen),
    }
  }
  return null
}