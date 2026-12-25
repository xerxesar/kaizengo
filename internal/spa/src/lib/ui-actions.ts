import { fetchAppMenus } from './menu-client'
import { downloadText } from './export'
import {
  appPath,
  findMenuByRoute,
  findMenuByView,
  formScreenFromCatalogView,
  menuItemHref,
  menuPagePath,
  modelFormScreenPath,
  modelScreenPath,
  navigateApp,
} from './menu-route'
import { fetchModelViews, formViewForModel, type ModelView } from './model-client'
import { modelCollectionMenu } from './open-model-view'
import { queueOpenRecord, withRecordParam } from './open-record'
import { fetchPlatformCatalog } from './platform-shell'
import { recordOpenTarget } from './record-open-target'
import type { MenuItem } from './types'

export type UiOpenTarget =
  | { kind: 'current' }
  | { kind: 'path'; path: string }
  | { kind: 'app'; app: string }
  | { kind: 'page'; app: string; page: string }
  | { kind: 'model'; app: string; model: string }
  | { kind: 'record'; app: string; model: string; id: string; form?: string }
  | { kind: 'create'; app: string; model: string; form?: string }

export type UiOpenAction = {
  type: 'open'
  newTab: boolean
  target: UiOpenTarget
  label?: string
}

export type UiDownloadAction = {
  type: 'download'
  filename: string
  mime: string
  content: string
  format?: 'csv' | 'json'
}

export type UiAction = UiOpenAction | UiDownloadAction

export type UiActionResult = {
  ok: boolean
  url?: string
  blocked?: boolean
  error?: string
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeTarget(raw: unknown): UiOpenTarget | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  const kind = stringField(t.kind)
  switch (kind) {
    case 'current':
      return { kind }
    case 'path': {
      const path = stringField(t.path)
      return path ? { kind, path } : null
    }
    case 'app': {
      const app = stringField(t.app)
      return app ? { kind, app } : null
    }
    case 'page': {
      const app = stringField(t.app)
      const page = stringField(t.page)
      return app && page ? { kind, app, page } : null
    }
    case 'model': {
      const app = stringField(t.app)
      const model = stringField(t.model)
      return app && model ? { kind, app, model } : null
    }
    case 'record': {
      const app = stringField(t.app)
      const model = stringField(t.model)
      const id = stringField(t.id)
      if (!app || !model || !id) return null
      const form = stringField(t.form)
      return form ? { kind, app, model, id, form } : { kind, app, model, id }
    }
    case 'create': {
      const app = stringField(t.app)
      const model = stringField(t.model)
      if (!app || !model) return null
      const form = stringField(t.form)
      return form ? { kind, app, model, form } : { kind, app, model }
    }
    default:
      return null
  }
}

function normalizeAction(raw: unknown): UiAction | null {
  if (!raw || typeof raw !== 'object') return null
  const a = raw as Record<string, unknown>
  const type = stringField(a.type)
  if (type === 'download') {
    const filename = stringField(a.filename)
    const content = typeof a.content === 'string' ? a.content : ''
    if (!filename || !content) return null
    const mime = stringField(a.mime) || 'application/octet-stream'
    const format = a.format === 'json' ? 'json' : a.format === 'csv' ? 'csv' : undefined
    return { type: 'download', filename, mime, content, ...(format ? { format } : {}) }
  }
  if (type !== 'open') return null
  const target = normalizeTarget(a.target)
  if (!target) return null
  const label = stringField(a.label)
  return {
    type: 'open',
    newTab: a.newTab === true,
    target,
    ...(label ? { label } : {}),
  }
}

function actionKey(action: UiAction): string {
  if (action.type === 'download') {
    return JSON.stringify([
      action.type,
      action.filename,
      action.mime,
      action.content.length,
      action.content.slice(0, 64),
    ])
  }
  return JSON.stringify([action.target, action.newTab])
}

/** Recursively pull browser navigation/download actions from a shell/tool result payload. */
export function collectUiActions(value: unknown): UiAction[] {
  const out: UiAction[] = []
  const seen = new Set<string>()
  const add = (candidate: unknown) => {
    const action = normalizeAction(candidate)
    if (!action) return
    const key = actionKey(action)
    if (seen.has(key)) return
    seen.add(key)
    out.push(action)
  }
  const walk = (node: unknown, depth: number) => {
    if (depth > 5 || node == null) return
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1)
      return
    }
    if (typeof node === 'string') {
      const text = node.trim()
      if (text.startsWith('{') || text.startsWith('[')) {
        try {
          walk(JSON.parse(text), depth + 1)
        } catch {
          /* ignore non-JSON shell output */
        }
      }
      return
    }
    if (typeof node !== 'object') return
    const rec = node as Record<string, unknown>
    if (rec.type === 'open' || rec.type === 'download') add(rec)
    if (rec.action && typeof rec.action === 'object') add(rec.action)
    if (Array.isArray(rec.actions)) {
      for (const item of rec.actions) add(item)
    }
    for (const key of ['data', 'result', 'output', 'results']) {
      if (rec[key] != null) walk(rec[key], depth + 1)
    }
  }
  walk(value, 0)
  return out
}

/** Pull actions from an AI SDK/assistant-ui assistant message's completed tool parts. */
export function collectUiActionsFromMessage(message: unknown): UiAction[] {
  if (!message || typeof message !== 'object') return []
  const parts = (message as { parts?: unknown }).parts
  if (!Array.isArray(parts)) return []
  const out: UiAction[] = []
  const seen = new Set<string>()
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    const p = part as Record<string, unknown>
    const type = stringField(p.type)
    if (type !== 'dynamic-tool' && !type.startsWith('tool-')) continue
    if (stringField(p.state) !== 'output-available') continue
    for (const action of collectUiActions(p.output ?? p.result)) {
      const key = actionKey(action)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(action)
    }
  }
  return out
}

function splitPathSuffix(raw: string): { path: string; suffix: string } {
  const idx = raw.search(/[?#]/)
  if (idx < 0) return { path: raw, suffix: '' }
  return { path: raw.slice(0, idx), suffix: raw.slice(idx) }
}

async function safeViews(app: string): Promise<ModelView[]> {
  try {
    return await fetchModelViews(app)
  } catch {
    return []
  }
}

async function safeMenus(app: string): Promise<MenuItem[]> {
  try {
    return await fetchAppMenus(app)
  } catch {
    return []
  }
}

async function resolvePageHref(app: string, page: string): Promise<string> {
  const { path, suffix } = splitPathSuffix(page)
  if (!path || path.startsWith('_')) return menuPagePath(app, page)
  const [menus, views] = await Promise.all([safeMenus(app), safeViews(app)])
  const leaf = findMenuByRoute(menus, path)
  if (leaf) return menuItemHref(app, leaf) + suffix
  const screen = views.find((view) => view.kind === 'screen' && view.name === path)
  if (screen) return modelFormScreenPath(app, screen.name) + suffix
  return menuPagePath(app, path) + suffix
}

async function resolveRecordHref(
  app: string,
  modelArg: string,
  id: string,
  formOverride: string | undefined,
  newTab: boolean,
): Promise<string> {
  const [views, menus] = await Promise.all([safeViews(app), safeMenus(app)])
  const model = await resolveModelAlias(app, modelArg, views)
  const modelRef = `${app}.${model}`
  const target = recordOpenTarget(model, views, menus)
  const formView =
    formOverride || target?.formView || formViewForModel(views, model)?.name
  let href = ''

  // Prefer the dedicated form screen route (e.g. /app/mines/_forms/BoreholeForm)
  // when the form view maps to a real screen page; otherwise fall back to the
  // collection screen that hosts it.
  if (formView) {
    const screen = formScreenFromCatalogView(formView)
    const screenPage = Boolean(
      screen && views.some((view) => view.kind === 'screen' && view.name === screen),
    )
    if (screenPage && screen) {
      href = modelFormScreenPath(app, screen)
    } else if (screen) {
      const menu = findMenuByView(menus, screen)
      if (menu) href = menuItemHref(app, menu)
    }
    if (!href && formOverride) {
      href = await formScreenHref(app, model, formView, views, menus)
    }
  }
  if (!href && !formOverride && target) {
    href = menuItemHref(app, target.menu)
  }
  if (!href) href = modelScreenPath(app, model)
  if (!newTab) queueOpenRecord(modelRef, id, formView, { notify: false })
  return withRecordParam(href, modelRef, id)
}

async function resolveCreateHref(
  app: string,
  modelArg: string,
  formOverride: string | undefined,
): Promise<string> {
  const [views, menus] = await Promise.all([safeViews(app), safeMenus(app)])
  const model = await resolveModelAlias(app, modelArg, views)
  const form = formOverride || formViewForModel(views, model)?.name
  if (!form) return modelScreenPath(app, model)
  return formScreenHref(app, model, form, views, menus)
}

function pluralModel(model: string): string {
  const m = model.trim().toLowerCase()
  if (!m) return ''
  if (m.endsWith('y') && m.length > 1 && !'aeiou'.includes(m[m.length - 2] ?? '')) {
    return `${m.slice(0, -1)}ies`
  }
  if (/(s|x|z|ch|sh)$/.test(m)) return `${m}es`
  return `${m}s`
}

async function resolveModelAlias(
  app: string,
  model: string,
  views: ModelView[],
): Promise<string> {
  const trimmed = model.trim()
  if (!trimmed) return trimmed
  if (views.some((view) => view.model === trimmed)) return trimmed
  try {
    const ops = await fetchPlatformCatalog()
    const direct = ops.find(
      (op) => op.app === app && op.model && (op.name === trimmed || op.model === trimmed),
    )
    if (direct?.model) return direct.model
  } catch {
    /* fall back to plural aliases from views */
  }
  const lower = trimmed.toLowerCase()
  const models = [...new Set(views.map((view) => view.model?.trim()).filter(Boolean) as string[])]
  const byPlural = models.find((m) => m.toLowerCase() === lower || pluralModel(m) === lower)
  return byPlural ?? trimmed
}

async function formScreenHref(
  app: string,
  model: string,
  formView: string,
  views: ModelView[],
  menus: MenuItem[],
): Promise<string> {
  const screen = formScreenFromCatalogView(formView)
  const screenPage = Boolean(
    screen && views.some((view) => view.kind === 'screen' && view.name === screen),
  )
  const menu =
    (screen ? findMenuByView(menus, screen) : null) ??
    findMenuByView(menus, formView)
  if (screenPage && screen) return modelFormScreenPath(app, screen)
  if (menu) return menuItemHref(app, menu)
  if (screen) return modelFormScreenPath(app, screen)
  return modelScreenPath(app, model)
}

/** Resolve a semantic open target to an in-app `/app/...` URL. */
export async function resolveOpenHref(target: UiOpenTarget, newTab = false): Promise<string> {
  switch (target.kind) {
    case 'current':
      return window.location.pathname + window.location.search + window.location.hash
    case 'path':
      return target.path
    case 'app':
      return appPath(target.app)
    case 'page':
      return resolvePageHref(target.app, target.page)
    case 'model': {
      const [views, menus] = await Promise.all([safeViews(target.app), safeMenus(target.app)])
      const model = await resolveModelAlias(target.app, target.model, views)
      const menu = modelCollectionMenu(model, views, menus)
      return menu ? menuItemHref(target.app, menu) : modelScreenPath(target.app, model)
    }
    case 'record':
      return resolveRecordHref(target.app, target.model, target.id, target.form, newTab)
    case 'create':
      return resolveCreateHref(target.app, target.model, target.form)
  }
}

/**
 * Execute an open action in the browser. `fromClick` lets a click handler
 * reserve a new tab synchronously (then navigate it after async resolution),
 * which avoids popup blockers.
 */
export async function runUiAction(
  action: UiAction,
  opts?: { fromClick?: boolean },
): Promise<UiActionResult> {
  if (typeof window === 'undefined') return { ok: false, error: 'browser not available' }
  if (action.type === 'download') {
    try {
      downloadText(action.filename, action.mime, action.content)
      return { ok: true, url: action.filename }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  let popup: Window | null = null
  if (action.newTab && opts?.fromClick) {
    popup = window.open('', '_blank')
    if (popup) {
      try {
        popup.opener = null
      } catch {
        /* ignore */
      }
    }
  }
  try {
    const href = await resolveOpenHref(action.target, action.newTab)
    if (!href) {
      popup?.close()
      return { ok: false, error: 'could not resolve target' }
    }
    if (action.newTab) {
      if (popup) {
        popup.location.href = href
        return { ok: true, url: href }
      }
      // Avoid the `noopener` feature here: it makes window.open return null,
      // which we would misread as a popup blocker. Blank-open first and clear
      // opener before navigating.
      const opened = window.open('', '_blank')
      if (!opened) return { ok: false, blocked: true, url: href }
      try {
        opened.opener = null
      } catch {
        /* ignore */
      }
      opened.location.href = href
      return { ok: true, url: href }
    }
    const current = window.location.pathname + window.location.search + window.location.hash
    if (href !== current) navigateApp(href)
    return { ok: true, url: href }
  } catch (e) {
    popup?.close()
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
