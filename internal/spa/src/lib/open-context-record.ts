import { fetchAppMenus } from './menu-client'
import {
  activateAppPath,
  formScreenFromCatalogView,
  findMenuByView,
  menuItemHref,
  type NavClick,
} from './menu-route'
import { humanizeLabel } from './labels'
import { fetchModelViews, formViewForModel } from './model-client'
import { queueOpenRecord, withRecordParam } from './open-record'
import { recordOpenTarget } from './record-open-target'

export type ContextRecordLink = {
  app?: string | null
  model?: string | null
  id: string
  label?: string | null
}

/** Navigate to the list (or default) screen and open this business record in its item form. */
export function openContextRecord(link: ContextRecordLink, event?: NavClick) {
  const app = link.app?.trim() ?? ''
  const model = link.model?.trim() ?? ''
  const id = link.id?.trim() ?? ''
  if (!app || !model || !id) return
  const modelRef = `${app}.${model}`

  void (async () => {
    const views = await fetchModelViews(app)
    const menus = await fetchAppMenus(app)
    const target = recordOpenTarget(model, views, menus)

    let formView = target?.formView
    let href: string | undefined

    if (target) {
      href = withRecordParam(menuItemHref(app, target.menu), modelRef, id)
    } else {
      const form = formViewForModel(views, model)?.name
      formView = form
      const screen = formScreenFromCatalogView(form)
      const item = screen ? findMenuByView(menus, screen) : null
      if (item) {
        href = withRecordParam(menuItemHref(app, item), modelRef, id)
      }
    }

    queueOpenRecord(modelRef, id, formView, { notify: false })
    if (href) {
      activateAppPath(href, event)
      return
    }
    window.dispatchEvent(
      new CustomEvent('kaizengo:open-record', {
        detail: { modelRef, id, formView },
      }),
    )
  })()
}

function cleanContextLabel(label: string | null | undefined): string {
  const text = label?.trim() ?? ''
  if (text === '' || text === '<nil>' || text === 'null') return ''
  return text
}

export function contextLinkLabel(link: ContextRecordLink): string {
  const fromLabel = cleanContextLabel(link.label)
  if (fromLabel) return fromLabel
  if (link.model?.trim()) return humanizeLabel(link.model)
  return link.id
}