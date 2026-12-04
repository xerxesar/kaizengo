import { currentMenuPage, menuPagePath } from '@/lib'

/** App name and optional section from `/app/appman/apps/<name>/<section>`. */
export function appFromMenuPage(page = currentMenuPage()): { name: string; focus: string } | null {
  const match = /^apps\/([^/]+)(?:\/(conflicts|history|migrate))?$/.exec(page)
  if (!match) return null
  const name = decodeURIComponent(match[1]).trim()
  if (!name) return null
  return { name, focus: match[2] ?? '' }
}

export function appListPath(): string {
  return menuPagePath('appman', 'apps')
}

export function appDetailPath(name: string, focus = ''): string {
  const seg = focus
    ? `apps/${encodeURIComponent(name)}/${focus}`
    : `apps/${encodeURIComponent(name)}`
  return menuPagePath('appman', seg)
}
