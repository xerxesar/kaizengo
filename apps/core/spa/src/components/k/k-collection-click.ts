/** Row/card click behavior for KCollection (props + app.yaml `itemClick` / `itemForm` / `itemOpen`). */

import type { ModelView } from '@/lib/model-client'

export type KCollectionItemAction = 'openForm' | 'none'

/** How an openForm click presents the record form. */
export type KCollectionItemOpen = 'auto' | 'inline' | 'dialog' | 'navigate'

export type KCollectionItemClick =
  | KCollectionItemAction
  | {
      action?: KCollectionItemAction
      /** Catalog form view name, screen name, or component id on the current screen. */
      form?: string
      /** Presentation when action is openForm (default auto). */
      open?: KCollectionItemOpen
    }

export type ResolvedItemClick = {
  action: KCollectionItemAction
  /** Resolved catalog form view name for KForm `view`. */
  formView?: string
  open: KCollectionItemOpen
}

const OPEN_MODES = new Set<KCollectionItemOpen>(['auto', 'inline', 'dialog', 'navigate'])

function isConfig(v: KCollectionItemClick): v is Extract<KCollectionItemClick, { action?: unknown }> {
  return typeof v === 'object' && v !== null
}

function trimOrEmpty(value?: string | null): string {
  return value?.trim() ?? ''
}

function parseOpen(value: string): KCollectionItemOpen | undefined {
  const v = value.trim().toLowerCase()
  if (OPEN_MODES.has(v as KCollectionItemOpen)) return v as KCollectionItemOpen
  return undefined
}

/**
 * Map `itemForm` to a catalog form view name (`GreetingForm.form`, `GreetingBoard.composer`, …).
 */
export function resolveFormCatalogView(
  formRef: string,
  screenView: string | undefined,
  views: ModelView[],
): string | undefined {
  const ref = trimOrEmpty(formRef)
  if (!ref) return undefined

  const formViews = views.filter((v) => v.kind === 'form')

  if (ref.includes('.')) {
    return formViews.some((v) => v.name === ref) ? ref : ref
  }

  if (screenView) {
    const sibling = `${screenView}.${ref}`
    if (formViews.some((v) => v.name === sibling)) return sibling
  }

  const prefix = `${ref}.`
  const onScreen = formViews.filter((v) => v.name.startsWith(prefix))
  if (onScreen.length > 0) {
    const named = onScreen.find((v) => v.name === `${ref}.form`)
    return (named ?? onScreen[0]).name
  }

  if (screenView) return `${screenView}.${ref}`
  return ref
}

export function resolveItemClick(options: {
  itemClick?: KCollectionItemClick
  itemOpen?: KCollectionItemOpen
  specItemClick?: string | null
  specItemForm?: string | null
  specItemOpen?: string | null
  screenView?: string
  catalogViews?: ModelView[]
}): ResolvedItemClick {
  let action: KCollectionItemAction = 'openForm'
  let formRef = ''
  let open: KCollectionItemOpen = 'auto'

  const specClick = trimOrEmpty(options.specItemClick)
  if (specClick === 'none') action = 'none'
  else if (specClick === 'openForm') action = 'openForm'
  formRef = trimOrEmpty(options.specItemForm)
  const specOpen = parseOpen(trimOrEmpty(options.specItemOpen))
  if (specOpen) open = specOpen

  const prop = options.itemClick
  if (prop != null) {
    if (typeof prop === 'string') {
      action = prop
    } else if (isConfig(prop)) {
      if (prop.action) action = prop.action
      formRef = trimOrEmpty(prop.form) || formRef
      if (prop.open) open = prop.open
    }
  }
  if (options.itemOpen) open = options.itemOpen

  let formView: string | undefined
  if (formRef) {
    if (options.catalogViews?.length) {
      formView = resolveFormCatalogView(formRef, options.screenView, options.catalogViews)
    } else if (formRef.includes('.')) {
      formView = formRef
    } else if (options.screenView) {
      formView = `${options.screenView}.${formRef}`
    } else {
      formView = formRef
    }
  }

  return { action, formView: formView || undefined, open }
}

/** @deprecated use resolveFormCatalogView */
export function resolveItemClickFormView(
  formRef: string,
  screenView?: string,
): string | undefined {
  const ref = trimOrEmpty(formRef)
  if (!ref) return undefined
  if (ref.includes('.')) return ref
  if (screenView) return `${screenView}.${ref}`
  return ref
}