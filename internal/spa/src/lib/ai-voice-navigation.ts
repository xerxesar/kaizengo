import { fetchNavApps } from './apps-menu'
import { t } from './i18n-runtime'
import { fetchAppMenus } from './menu-client'
import { menuRouteOf } from './menu-route'
import type { MenuItem } from './types'

export const APP_SHORTCUTS: ReadonlyArray<{ route: string; aliases: readonly string[] }> = [
  {
    route: 'home',
    aliases: ['home', 'خانه', 'صفحه اصلی', 'داشبورد', 'dashboard'],
  },
  {
    route: 'mines',
    aliases: ['mines', 'mine', 'معادن', 'معدن', 'اپ معادن', 'برنامه معادن'],
  },
  {
    route: 'procure',
    aliases: [
      'procure',
      'purchasing',
      'purchase',
      'purchase requests',
      'purchase request',
      'خرید',
      'خریدها',
      'تدارکات',
      'درخواست خرید',
      'درخواست های خرید',
      'درخواست‌های خرید',
      'سفارش خرید',
    ],
  },
  {
    route: 'inventory',
    aliases: ['inventory', 'stock', 'انبار', 'موجودی'],
  },
  {
    route: 'maps',
    aliases: ['maps', 'map', 'نقشه', 'نقشه ها', 'نقشه‌ها'],
  },
  {
    route: 'calendar',
    aliases: ['calendar', 'تقویم'],
  },
  {
    route: 'duties',
    aliases: ['duties', 'tasks', 'وظایف', 'کارها', 'تکالیف'],
  },
  {
    route: 'audit',
    aliases: ['audit', 'ممیزی', 'گزارش ها', 'گزارش‌ها'],
  },
  {
    route: 'billing',
    aliases: ['billing', 'صورتحساب', 'صورت حساب', 'هزینه ها', 'هزینه‌ها'],
  },
  {
    route: 'forms',
    aliases: ['forms', 'form', 'فرم', 'فرم ها', 'فرم‌ها'],
  },
  {
    route: 'automation',
    aliases: ['automation', 'اتوماسیون', 'خودکارسازی'],
  },
  {
    route: 'storage',
    aliases: ['storage', 'files', 'ذخیره سازی', 'ذخیره‌سازی', 'فایل ها', 'فایل‌ها'],
  },
  {
    route: 'settings',
    aliases: ['settings', 'setting', 'تنظیمات'],
  },
  {
    route: 'appman',
    aliases: ['apps', 'app manager', 'appman', 'برنامه ها', 'برنامه‌ها', 'مدیر برنامه'],
  },
  {
    route: 'permissions',
    aliases: ['permissions', 'دسترسی ها', 'دسترسی‌ها', 'مجوزها'],
  },
  {
    route: 'identity',
    aliases: ['identity', 'organization', 'هویت', 'سازمان', 'هویت و سازمان'],
  },
  {
    route: 'status',
    aliases: ['status', 'وضعیت'],
  },
  {
    route: 'ai',
    aliases: ['assistant', 'ai assistant', 'ai', 'دستیار', 'هوش مصنوعی'],
  },
]

export function normalizeCommandText(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .replace(/[\u064b-\u065f\u0670]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeMenuTerm(text: string): string {
  return normalizeCommandText(text.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))
}

function stemToken(token: string): string {
  return token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token
}

function menuTokens(text: string): string[] {
  const normalized = normalizeMenuTerm(text)
  if (!normalized) return []
  return normalized
    .split(' ')
    .filter(Boolean)
    .filter((token) => !FILLER_MENU_WORDS.has(token))
    .map(stemToken)
}

type OpenPhraseMatch = { target: string }

const OPEN_PREFIXES = [
  'open the ',
  'open ',
  'go to ',
  'take me to ',
  'navigate to ',
  'go into ',
  'show me ',
  'show ',
  'switch to ',
  'launch ',
  'start ',
  'برو به ',
  'برو تو ',
  'برو توی ',
  'نمایش بده ',
  'نشان بده ',
  'باز کن ',
]

const OPEN_SUFFIXES = [
  ' رو باز کن',
  ' را باز کن',
  ' رو بازکن',
  ' را بازکن',
  ' رو باز کنید',
  ' را باز کنید',
  ' رو باز نما',
  ' را باز نما',
  ' رو نمایش بده',
  ' را نمایش بده',
  ' رو نشون بده',
  ' را نشون بده',
]

const FILLER_MENU_WORDS = new Set([
  'page',
  'screen',
  'view',
  'section',
  'tab',
  'list',
  'menu',
  'app',
  'application',
  'program',
  'صفحه',
  'بخش',
  'تب',
  'لیست',
  'منو',
  'برنامه',
])

function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  const current = new Array<number>(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    current[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      )
    }
    for (let j = 0; j <= b.length; j++) previous[j] = current[j]
  }
  return previous[b.length]
}

function tokensClose(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 4) return false
  return editDistance(a, b) <= 1
}

const OPEN_TAILS = [
  ' بفرست',
  ' بفرستش',
  ' ارسال کن',
  ' ارسال',
  ' send it',
  ' send',
]

const APP_LEADERS = ['اپ ', 'برنامه ', 'app ', 'application ']

/** Extract an app/menu navigation target from phrases like “open mines.boreholes” or “اپ معادن رو باز کن”. */
export function parseOpenIntent(text: string): OpenPhraseMatch | null {
  let normalized = normalizeCommandText(text)
  if (!normalized) return null
  for (const tail of OPEN_TAILS) {
    if (normalized.endsWith(tail)) {
      normalized = normalized.slice(0, -tail.length).trim()
      break
    }
  }
  normalized = normalized.replace(/\s+لطفا$/, '').trim()
  let matched = false
  for (const suffix of OPEN_SUFFIXES) {
    if (normalized.endsWith(suffix)) {
      normalized = normalized.slice(0, -suffix.length).trim()
      matched = true
      break
    }
  }
  for (const prefix of OPEN_PREFIXES) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length).trim()
      matched = true
      break
    }
  }
  if (!matched && normalized.startsWith('open') && normalized.length > 4) {
    const rest = normalized.slice(4).trim()
    const firstToken = rest.split(' ')[0] ?? ''
    if (STATIC_APP_ALIASES.some((alias) => tokensClose(firstToken, alias.tokens[0] ?? ''))) {
      normalized = rest
      matched = true
    }
  }
  if (!matched) return null
  for (const leader of APP_LEADERS) {
    if (normalized.startsWith(leader)) {
      normalized = normalized.slice(leader.length).trim()
      break
    }
  }
  for (const prefix of ['صفحه ', 'صفحه ی ', 'فهرست ', 'لیست ']) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length).trim()
      break
    }
  }
  normalized = normalized
    .replace(/\s+(app|application|program|page|pages|view|list|screen|برنامه|صفحه|فهرست|لیست)$/, '')
    .trim()
  if (!normalized) return null
  return { target: normalized }
}

type AppAlias = { tokens: string[]; route: string }

const STATIC_APP_ALIASES: AppAlias[] = (() => {
  const list: AppAlias[] = []
  for (const app of APP_SHORTCUTS) {
    const names = new Set([app.route, ...app.aliases])
    for (const name of names) {
      const tokens = normalizeCommandText(name).split(' ').filter(Boolean)
      if (tokens.length) list.push({ tokens, route: app.route })
    }
  }
  return list.sort((a, b) => b.tokens.length - a.tokens.length || b.tokens.join(' ').length - a.tokens.join(' ').length)
})()

function matchAliasPrefix(targetTokens: string[], aliases: AppAlias[]): { route: string; query: string } | null {
  for (const alias of aliases) {
    if (alias.tokens.length > targetTokens.length) continue
    if (alias.tokens.every((token, index) => targetTokens[index] === token)) {
      return {
        route: alias.route,
        query: targetTokens.slice(alias.tokens.length).join(' ').trim(),
      }
    }
  }
  let best: { route: string; query: string; edits: number } | null = null
  for (const alias of aliases) {
    if (alias.tokens.length > targetTokens.length) continue
    let edits = 0
    let matched = true
    for (let index = 0; index < alias.tokens.length; index++) {
      const targetToken = targetTokens[index]
      const aliasToken = alias.tokens[index]
      if (targetToken === aliasToken) continue
      if (!tokensClose(targetToken, aliasToken)) {
        matched = false
        break
      }
      edits++
      if (edits > 1) {
        matched = false
        break
      }
    }
    if (!matched) continue
    if (!best || edits < best.edits) {
      best = {
        route: alias.route,
        query: targetTokens.slice(alias.tokens.length).join(' ').trim(),
        edits,
      }
    }
  }
  if (!best) return null
  return { route: best.route, query: best.query }
}

let navAppsPromise: Promise<Awaited<ReturnType<typeof fetchNavApps>>> | null = null

async function loadNavApps() {
  if (!navAppsPromise) {
    navAppsPromise = fetchNavApps().catch((error: unknown) => {
      navAppsPromise = null
      throw error
    })
  }
  return navAppsPromise
}

async function resolveAppTarget(target: string): Promise<{ route: string; query: string } | null> {
  const tokens = normalizeCommandText(target).split(' ').filter(Boolean)
  if (!tokens.length) return null
  const staticMatch = matchAliasPrefix(tokens, STATIC_APP_ALIASES)
  if (staticMatch) return staticMatch
  try {
    const apps = await loadNavApps()
    const aliases: AppAlias[] = []
    for (const app of apps) {
      const names = new Set([
        app.route,
        app.id,
        app.title,
        app.titleKey ? t(app.titleKey) : '',
      ])
      for (const name of names) {
        const aliasTokens = normalizeCommandText(name).split(' ').filter(Boolean)
        if (aliasTokens.length) aliases.push({ tokens: aliasTokens, route: app.route })
      }
    }
    aliases.sort((a, b) => b.tokens.length - a.tokens.length)
    return matchAliasPrefix(tokens, aliases)
  } catch {
    return null
  }
}

const menuCache = new Map<string, Promise<MenuItem[]>>()

async function loadMenus(app: string): Promise<MenuItem[]> {
  let pending = menuCache.get(app)
  if (!pending) {
    pending = fetchAppMenus(app)
    menuCache.set(app, pending)
    pending.catch(() => {
      if (menuCache.get(app) === pending) menuCache.delete(app)
    })
  }
  return pending
}

type MenuTerm = { tokens: string[]; weight: number }
type MenuLeaf = { item: MenuItem; terms: MenuTerm[] }

function menuNodeTerms(node: MenuItem, weightScale = 1): MenuTerm[] {
  const labelKeySuffix = node.labelKey?.split('.').pop() ?? ''
  const values: Array<[string, number]> = [
    [node.label ?? '', 100],
    [node.labelKey ? t(node.labelKey) : '', 100],
    [labelKeySuffix, 70],
    [node.id ?? '', 85],
    [node.route ?? '', 90],
    [node.view ?? '', 80],
    [node.model ?? '', 80],
    [node.component ?? '', 60],
  ]
  const terms: MenuTerm[] = []
  for (const [value, weight] of values) {
    const tokens = menuTokens(value)
    if (tokens.length) terms.push({ tokens, weight: weight * weightScale })
  }
  return terms
}

function collectMenuLeaves(
  items: MenuItem[],
  ancestorTerms: MenuTerm[] = [],
  out: MenuLeaf[] = [],
): MenuLeaf[] {
  for (const item of items) {
    const ownTerms = menuNodeTerms(item)
    if (item.children?.length) {
      const inherited = [...ancestorTerms, ...ownTerms.map((term) => ({ ...term, weight: term.weight * 0.55 }))]
      collectMenuLeaves(item.children, inherited, out)
      continue
    }
    out.push({ item, terms: [...ownTerms, ...ancestorTerms] })
  }
  return out
}

function scoreMenuLeaf(queryTokens: string[], terms: MenuTerm[]): number {
  let best = 0
  for (const term of terms) {
    if (term.tokens.length === 0) continue
    let fuzzy = 0
    let matched = true
    for (const queryToken of queryTokens) {
      if (term.tokens.includes(queryToken)) continue
      if (term.tokens.some((token) => tokensClose(queryToken, token))) {
        fuzzy++
        continue
      }
      matched = false
      break
    }
    if (!matched) continue
    const exact =
      fuzzy === 0 &&
      queryTokens.length === term.tokens.length &&
      queryTokens.every((token, index) => token === term.tokens[index])
    const score =
      Math.max(0, term.weight - fuzzy * 18) +
      (exact ? 50 : 25 * (queryTokens.length / term.tokens.length))
    if (score > best) best = score
  }
  return best
}

type MenuMatch = { item: MenuItem; score: number }

async function findMenuMatch(app: string, query: string): Promise<MenuMatch | null> {
  const queryTokens = menuTokens(query)
  if (!queryTokens.length) return null
  let menus: MenuItem[]
  try {
    menus = await loadMenus(app)
  } catch {
    return null
  }
  const leaves = collectMenuLeaves(menus)
  let best: MenuLeaf | null = null
  let bestScore = 0
  for (const leaf of leaves) {
    const score = scoreMenuLeaf(queryTokens, leaf.terms)
    if (score > bestScore) {
      best = leaf
      bestScore = score
    }
  }
  return best && bestScore >= 20 ? { item: best.item, score: bestScore } : null
}

async function resolveMenuTarget(app: string, query: string): Promise<MenuItem | null> {
  const match = await findMenuMatch(app, query)
  return match?.item ?? null
}

async function searchMenuAcrossApps(
  query: string,
): Promise<{ app: string; item: MenuItem } | null> {
  const queryTokens = menuTokens(query)
  if (!queryTokens.length) return null
  let apps: Awaited<ReturnType<typeof loadNavApps>>
  try {
    apps = await loadNavApps()
  } catch {
    return null
  }
  const settled = await Promise.allSettled(
    apps.map(async (app) => {
      const match = await findMenuMatch(app.route, query)
      return match ? { app: app.route, item: match.item, score: match.score } : null
    }),
  )
  const matches = settled
    .flatMap((result) => (result.status === 'fulfilled' && result.value ? [result.value] : []))
    .sort((a, b) => b.score - a.score)
  if (!matches.length) return null
  const top = matches[0]
  const runnerUp = matches[1]
  if (runnerUp && runnerUp.app !== top.app && runnerUp.score === top.score) return null
  return { app: top.app, item: top.item }
}

export type VoiceNavigationResult =
  | { ok: true; app: string; path: string }
  | { ok: false; app?: string }

/** Resolve an app or app.menu target into a shell path (e.g. `/mines/borehole_list`). */
export async function resolveVoiceNavigation(
  target: string,
  opts?: { currentApp?: string },
): Promise<VoiceNavigationResult> {
  const app = await resolveAppTarget(target)
  if (!app) {
    const currentApp = opts?.currentApp?.trim()
    if (currentApp) {
      const menu = await resolveMenuTarget(currentApp, target)
      if (menu) {
        return {
          ok: true,
          app: currentApp,
          path: `/${currentApp}/${menuRouteOf(menu)}`,
        }
      }
    }
    const global = await searchMenuAcrossApps(target)
    if (global) {
      return {
        ok: true,
        app: global.app,
        path: `/${global.app}/${menuRouteOf(global.item)}`,
      }
    }
    return { ok: false }
  }
  if (!app.query) return { ok: true, app: app.route, path: `/${app.route}` }
  const menu = await resolveMenuTarget(app.route, app.query)
  if (!menu) return { ok: false, app: app.route }
  return {
    ok: true,
    app: app.route,
    path: `/${app.route}/${menuRouteOf(menu)}`,
  }
}
