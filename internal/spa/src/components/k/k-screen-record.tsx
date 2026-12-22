import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { isNamespaced, parseNamespace } from '@/lib/namespace'
import { fetchAppMenus } from '@/lib/menu-client'
import {
  formScreenFromCatalogView,
  findMenuByView,
  menuItemHref,
  modelFormScreenPath,
  navigateApp,
  wantsNewTab,
  type NavClick,
} from '@/lib/menu-route'
import { fetchModelViews, formViewForModel } from '@/lib/model-client'
import {
  clearQueuedRecord,
  queueOpenRecord,
  readRecordFromUrl,
  syncRecordInUrl,
  takeQueuedOpen,
  withRecordParam,
  type QueuedOpenRecord,
} from '@/lib/open-record'
import type { KCollectionItemOpen } from './k-collection-click'
import { KForm } from './KForm'

export type ScreenRecordDialog = {
  modelRef: string
  id: string
  view?: string
  /** Create dialog: empty id and a blank KForm. */
  mode?: 'create'
  defaults?: Record<string, unknown>
}

export type OpenCreateOptions = {
  view?: string
  defaults?: Record<string, unknown>
}

export type RecordDialogFooter = (dialog: ScreenRecordDialog) => ReactNode

export type OpenRecordOptions = {
  view?: string
  open?: KCollectionItemOpen
  app?: string
  /** Ctrl/Cmd-click: open the record URL in a new tab. */
  event?: NavClick | null
}

type ScreenRecordContextValue = {
  selectedId: (modelRef: string) => string
  /** Select into a sibling / screen form and mirror the id in `kgRecord`. */
  selectRecord: (modelRef: string, id: string) => void
  openRecord: (modelRef: string, id: string, options?: OpenRecordOptions) => void
  openCreate: (modelRef: string, options?: OpenCreateOptions) => void
  clearRecord: (modelRef: string) => void
  registerInlineForm: (modelRef: string, formView?: string) => () => void
  hasInlineForm: (modelRef: string, formView?: string) => boolean
  /** Bumped after a form save/delete so visible collections and forms refetch. */
  dataRevision: number
  notifyDataChanged: () => void
  /** Extra controls rendered under the record dialog for this model. */
  registerDialogFooter: (modelRef: string, render: RecordDialogFooter) => () => void
}

function inlineFormKey(modelRef: string, formView?: string): string {
  const model = modelRef.trim()
  const view = formView?.trim()
  if (!model) return ''
  return view ? `${model}\0${view}` : model
}

function hasAnyInlineForm(keys: Set<string>, modelRef: string): boolean {
  const model = modelRef.trim()
  if (!model) return false
  if (keys.has(model)) return true
  for (const key of keys) {
    if (key.startsWith(model + '\0')) return true
  }
  return false
}


function modelScreenPathFromMenus(app: string, screen: string, fallback: string): Promise<string> {
  return fetchAppMenus(app).then((menus) => {
    const item = findMenuByView(menus, screen)
    return item ? menuItemHref(app, item) : fallback
  })
}

const ScreenRecordContext = createContext<ScreenRecordContextValue | null>(null)

export function recordIdOf(
  item: Record<string, unknown>,
  keyField = 'id',
): string | null {
  const raw = item[keyField] ?? item.id
  if (raw == null) return null
  const id = String(raw).trim()
  return id ? id : null
}

export function useScreenRecord(): ScreenRecordContextValue {
  const ctx = useContext(ScreenRecordContext)
  if (!ctx) {
    throw new Error('useScreenRecord() requires <ScreenRecordProvider>')
  }
  return ctx
}

/** Safe for presentational widgets used outside a spec screen. */
export function useScreenRecordOptional(): ScreenRecordContextValue | null {
  return useContext(ScreenRecordContext)
}

function consumeQueuedOpen(): QueuedOpenRecord | null {
  return takeQueuedOpen()
}

export function ScreenRecordProvider({ children }: { children: ReactNode }) {
  const bootQueued = useRef<QueuedOpenRecord | null | undefined>(undefined)
  if (bootQueued.current === undefined) {
    bootQueued.current = consumeQueuedOpen()
  }
  const [selected, setSelected] = useState<Record<string, string>>(() => {
    const next = { ...readRecordFromUrl() }
    const q = bootQueued.current
    if (q) next[q.modelRef] = q.id
    return next
  })
  const [dialog, setDialog] = useState<ScreenRecordDialog | null>(null)
  const [dataRevision, setDataRevision] = useState(0)
  const [footers, setFooters] = useState<Record<string, RecordDialogFooter>>({})
  const inlineFormsRef = useRef(new Set<string>())
  const [, bump] = useState(0)

  const notifyDataChanged = useCallback(() => {
    setDataRevision((n) => n + 1)
  }, [])

  const registerInlineForm = useCallback((modelRef: string, formView?: string) => {
    const key = inlineFormKey(modelRef, formView)
    if (!key) return () => {}
    inlineFormsRef.current.add(key)
    bump((v) => v + 1)
    return () => {
      inlineFormsRef.current.delete(key)
      bump((v) => v + 1)
    }
  }, [])

  const hasInlineForm = useCallback((modelRef: string, formView?: string) => {
    const keys = inlineFormsRef.current
    const key = inlineFormKey(modelRef, formView)
    if (formView?.trim()) return keys.has(key)
    return hasAnyInlineForm(keys, modelRef)
  }, [])

  const selectedId = useCallback(
    (modelRef: string) => selected[modelRef.trim()] ?? '',
    [selected],
  )

  const clearRecord = useCallback((modelRef: string) => {
    const key = modelRef.trim()
    if (!key) return
    setSelected((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
    setDialog((prev) => (prev?.modelRef === key ? null : prev))
    const fromUrl = readRecordFromUrl()
    if (fromUrl[key]) syncRecordInUrl(key, '')
  }, [])

  const selectRecord = useCallback((modelRef: string, recordId: string) => {
    const key = modelRef.trim()
    if (!key || !recordId) return
    setSelected((prev) => ({ ...prev, [key]: recordId }))
    setDialog(null)
    syncRecordInUrl(key, recordId)
  }, [])

  const openDialog = useCallback((modelRef: string, recordId: string, view?: string) => {
    setDialog({
      modelRef: modelRef.trim(),
      id: recordId,
      view: view?.trim() || undefined,
    })
  }, [])

  const openCreate = useCallback((modelRef: string, options?: OpenCreateOptions) => {
    const key = modelRef.trim()
    if (!key) return
    setDialog({
      modelRef: key,
      id: '',
      view: options?.view?.trim() || undefined,
      mode: 'create',
      defaults: options?.defaults,
    })
  }, [])

  const openRecord = useCallback(
    (modelRef: string, id: string, options?: OpenRecordOptions) => {
      const key = modelRef.trim()
      const recordId = id.trim()
      if (!key || !recordId) return

      const open = options?.open ?? 'auto'
      const viewName = options?.view?.trim() || undefined
      const newTab = wantsNewTab(options?.event)
      const inlineAvailable =
        (viewName && hasInlineForm(key, viewName)) || (!viewName && hasInlineForm(key))

      if (newTab) {
        const current = window.location.pathname + window.location.search + window.location.hash
        if (open === 'navigate') {
          const app = options?.app?.trim()
          const screen =
            formScreenFromCatalogView(viewName) ?? formScreenFromCatalogView(options?.view)
          if (app && screen) {
            void fetchModelViews(app).then((views) => {
              const screenPage = views.some((v) => v.kind === 'screen' && v.name === screen)
              const base = screenPage
                ? Promise.resolve(modelFormScreenPath(app, screen))
                : modelScreenPathFromMenus(app, screen, current)
              void base.then((href) => window.open(withRecordParam(href, key, recordId), '_blank', 'noopener'))
            })
            return
          }
        }
        window.open(withRecordParam(current, key, recordId), '_blank', 'noopener')
        return
      }

      if (open === 'inline') {
        if (inlineAvailable) selectRecord(key, recordId)
        return
      }

      if (open === 'navigate') {
        const app = options?.app?.trim()
        const screen =
          formScreenFromCatalogView(viewName) ?? formScreenFromCatalogView(options?.view)
        if (!app || !screen) {
          selectRecord(key, recordId)
          openDialog(key, recordId, viewName)
          return
        }
        void fetchModelViews(app).then((views) => {
          const screenPage = views.some((v) => v.kind === 'screen' && v.name === screen)
          if (screenPage) {
            const href = withRecordParam(modelFormScreenPath(app, screen), key, recordId)
            queueOpenRecord(key, recordId, viewName, { notify: false })
            navigateApp(href)
            return
          }
          void fetchAppMenus(app).then((menus) => {
            const item = findMenuByView(menus, screen)
            if (!item) {
              selectRecord(key, recordId)
              openDialog(key, recordId, viewName)
              return
            }
            const href = withRecordParam(menuItemHref(app, item), key, recordId)
            queueOpenRecord(key, recordId, viewName, { notify: false })
            navigateApp(href)
          })
        })
        return
      }

      if (open === 'dialog') {
        openDialog(key, recordId, viewName)
        return
      }

      // auto: inline when a sibling form is mounted, else dialog
      if (inlineAvailable) {
        selectRecord(key, recordId)
        return
      }
      openDialog(key, recordId, viewName)
    },
    [hasInlineForm, openDialog, selectRecord],
  )

  const registerDialogFooter = useCallback((modelRef: string, render: RecordDialogFooter) => {
    const key = modelRef.trim()
    if (!key) return () => {}
    setFooters((prev) => ({ ...prev, [key]: render }))
    return () => {
      setFooters((prev) => {
        if (prev[key] !== render) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }, [])

  useEffect(() => {
    let alive = true
    const onOpen = (event: Event) => {
      const detail = (
        event as CustomEvent<{ modelRef?: string; id?: string; formView?: string }>
      ).detail
      const modelRef = detail?.modelRef?.trim() ?? ''
      const recordId = detail?.id?.trim() ?? ''
      if (!modelRef || !recordId) return
      openRecord(modelRef, recordId, { view: detail?.formView?.trim() || undefined })
      // This page stays mounted for a same-screen open. A navigation unmounts
      // first, and the next screen still has the queued record.
      requestAnimationFrame(() => {
        if (alive) clearQueuedRecord()
      })
    }
    window.addEventListener('kaizengo:open-record', onOpen)
    return () => {
      alive = false
      window.removeEventListener('kaizengo:open-record', onOpen)
    }
  }, [openRecord])

  const value = useMemo(
    () => ({
      selectedId,
      selectRecord,
      openRecord,
      openCreate,
      clearRecord,
      registerInlineForm,
      hasInlineForm,
      dataRevision,
      notifyDataChanged,
      registerDialogFooter,
    }),
    [
      selectedId,
      selectRecord,
      openRecord,
      openCreate,
      clearRecord,
      registerInlineForm,
      hasInlineForm,
      dataRevision,
      notifyDataChanged,
      registerDialogFooter,
    ],
  )

  return (
    <ScreenRecordContext.Provider value={value}>
      {children}
      <Dialog
        open={Boolean(dialog)}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
        className="max-w-3xl"
      >
        {dialog ? (
          <RecordDialogBody
            dialog={dialog}
            footer={footers[dialog.modelRef]}
            onClose={() => setDialog(null)}
          />
        ) : null}
      </Dialog>
    </ScreenRecordContext.Provider>
  )
}

function RecordDialogBody({
  dialog,
  footer,
  onClose,
}: {
  dialog: ScreenRecordDialog
  footer?: RecordDialogFooter
  onClose: () => void
}) {
  const i18n = getI18n()
  const modelName = isNamespaced(dialog.modelRef)
    ? parseNamespace(dialog.modelRef).name
    : dialog.modelRef
  const app = isNamespaced(dialog.modelRef) ? parseNamespace(dialog.modelRef).app : ''
  const creating = dialog.mode === 'create'
  const fallback = humanizeLabel(modelName)
  const [title, setTitle] = useState(fallback)
  useEffect(() => {
    if (creating) {
      setTitle(
        translateOr(
          i18n.t,
          [`${app}.menu.${modelName}_new`, 'k.form.new'],
          `New ${fallback}`,
        ),
      )
      return
    }
    if (!app) return
    let cancel = false
    void fetchModelViews(app)
      .then((views) => {
        if (cancel) return
        const match = dialog.view
          ? views.find((view) => view.kind === 'form' && view.name === dialog.view)
          : formViewForModel(views, modelName)
        const group = match?.groups?.[0]
        setTitle(
          translateOr(
            i18n.t,
            [group?.labelKey ?? '', match?.labelKey ?? ''],
            group?.label?.trim() || match?.label?.trim() || fallback,
          ),
        )
      })
      .catch(() => {
        /* keep the model name */
      })
    return () => {
      cancel = true
    }
  }, [app, dialog.view, fallback, modelName, i18n.t, creating])
  const extra = creating ? null : footer?.(dialog)
  const formId = 'k-record-dialog-form'
  return (
    <>
      <DialogHeader className="flex shrink-0 flex-row items-center gap-2">
        <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
        <Button type="button" variant="ghost" size="sm" className="px-2" onClick={onClose} aria-label="Close">
          <X className="h-4 w-4" />
        </Button>
      </DialogHeader>
      <DialogContent className="min-h-0 flex-1 px-5 py-4">
        <KForm
          key={`${dialog.modelRef}:${dialog.id}:${dialog.view ?? ''}:${creating ? 'create' : 'edit'}`}
          model={dialog.modelRef}
          id={creating ? undefined : dialog.id}
          view={dialog.view}
          formId={formId}
          linkSelection={false}
          chrome="plain"
          defaults={creating ? dialog.defaults : undefined}
          onCancel={onClose}
          onsuccess={creating ? () => onClose() : undefined}
        />
      </DialogContent>
      {extra ? (
        <div className="shrink-0 border-t border-[var(--kg-border)] px-5 py-3">{extra}</div>
      ) : null}
    </>
  )
}