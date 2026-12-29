import type { NavEntry } from './nav'

export type AppsMenuLayout = 'columns' | 'sections'

export type AppsMenuSettings = {
  layout: AppsMenuLayout
  columns: number
  categoryOrder: string[]
  hiddenApps: string[]
}

export const DEFAULT_APPS_MENU_SETTINGS: AppsMenuSettings = {
  layout: 'columns',
  columns: 3,
  categoryOrder: [],
  hiddenApps: [],
}

export function normalizeAppsMenuSettings(raw: unknown): AppsMenuSettings {
  const data =
    raw && typeof raw === 'object' ? (raw as Partial<AppsMenuSettings>) : {}
  const columns = Number(data.columns)
  return {
    layout: data.layout === 'sections' ? 'sections' : 'columns',
    columns:
      Number.isFinite(columns) && columns >= 1
        ? Math.min(4, Math.floor(columns))
        : DEFAULT_APPS_MENU_SETTINGS.columns,
    categoryOrder: Array.isArray(data.categoryOrder)
      ? data.categoryOrder.map((value) => String(value).trim()).filter(Boolean)
      : [],
    hiddenApps: Array.isArray(data.hiddenApps)
      ? data.hiddenApps.map((value) => String(value).trim()).filter(Boolean)
      : [],
  }
}

export async function fetchNavApps(): Promise<NavEntry[]> {
  const res = await fetch('/api/apps', { credentials: 'include' })
  if (!res.ok) throw new Error(`Failed to load apps (${res.status})`)
  return (await res.json()) as NavEntry[]
}

export async function fetchAppsMenuSettings(): Promise<AppsMenuSettings> {
  const res = await fetch('/api/apps/menu', { credentials: 'include' })
  if (!res.ok) return DEFAULT_APPS_MENU_SETTINGS
  return normalizeAppsMenuSettings(await res.json())
}

/** Trim and de-duplicate category labels case-insensitively, keeping first spelling. */
export function dedupeCategoryLabels(labels: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of labels) {
    const label = raw.trim()
    if (!label) continue
    const key = label.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(label)
  }
  return out
}

/** Put configured category labels first (in order), remaining labels alphabetically. */
export function orderCategoryLabels(labels: string[], order: string[]): string[] {
  const unique = dedupeCategoryLabels(labels)
  const rank = new Map<string, number>()
  for (const raw of order) {
    const key = raw.trim().toLocaleLowerCase()
    if (key && !rank.has(key)) rank.set(key, rank.size)
  }
  return unique.sort((a, b) => {
    const ra = rank.get(a.toLocaleLowerCase())
    const rb = rank.get(b.toLocaleLowerCase())
    if (ra !== undefined && rb !== undefined) return ra - rb
    if (ra !== undefined) return -1
    if (rb !== undefined) return 1
    return a.localeCompare(b)
  })
}

/** All distinct category labels declared by the app catalog. */
export function collectAppCategories(apps: NavEntry[]): string[] {
  return dedupeCategoryLabels(apps.flatMap((app) => app.categories ?? []))
}
