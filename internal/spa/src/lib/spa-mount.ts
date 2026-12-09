import type { MenuItem } from './types'

/** Context when resolving which app owns the active menu leaf / view. */
export type SpaMountContext = {
  /** App whose URL/menus are active (e.g. `settings`). */
  hostApp: string
  /** Content app (`sourceApp` from exports, or `hostApp`). */
  app: string
  /** View name from the selected menu leaf. */
  view?: string
  /** Optional exported component id (cross-app contributions). */
  component?: string
  /** URL page segment. */
  page?: string
}

/** Which app's views/components should render this menu leaf (`sourceApp` or host). */
export function contentAppForMenu(item: MenuItem | null | undefined, hostApp: string): string {
  const fromItem = item?.sourceApp?.trim()
  if (fromItem) return fromItem
  return (hostApp ?? '').trim()
}
