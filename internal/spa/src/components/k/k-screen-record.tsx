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
import { useSpecRevision } from '@/lib/spec-refresh'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getI18n, t as translate } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { requestConfirm } from '@/lib/confirm'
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
import { KRecordPager } from './KRecordPager'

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
  /** Ordered record ids from the active collection (record prev/next pager). */
  registerRecordList: (modelRef: string, ids: string[]) => () => void
  recordNav: (modelRef: string, id: string) => RecordNav | null
  /** Register/unregister a mounted form's dirty state for navigation guards. */
  setFormDirty: (key: string, dirty: boolean) => void
  /** Reactive aggregate of registered dirty forms (for disabled link buttons). */
  hasDirtyForms: boolean
}

export type RecordNav = {
  index: number
  total: number
  prevId?: string
  nextId?: string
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
  const [recordLists, setRecordLists] = useState<Record<string, string[]>>({})
  const inlineFormsRef = useRef(new Set<string>())
  const dirtyKeysRef = useRef(new Set<string>())
  const [hasDirtyForms, setHasDirtyForms] = useState(false)
  const [, bump] = useState(0)
  const specRevision = useSpecRevision()
  const lastSpecRevision = useRef(specRevision)

  const notifyDataChanged = useCallback(() => {
    setDataRevision((n) => n + 1)
  }, [])

  useEffect(() => {
    if (specRevision === lastSpecRevision.current) return
    lastSpecRevision.current = specRevision
    notifyDataChanged()
  }, [specRevision, notifyDataChanged])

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

  const registerRecordList = useCallback((modelRef: string, ids: string[]) => {
    const key = modelRef.trim()
    if (!key) return () => {}
    setRecordLists((prev) => {
      const current = prev[key]
      if (
        current &&
        current.length === ids.length &&
        current.every((id, index) => id === ids[index])
      ) {
        return prev
      }
      return { ...prev, [key]: ids }
    })
    return () => {
      setRecordLists((prev) => {
        if (prev[key] !== ids) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }, [])

  const recordNav = useCallback(
    (modelRef: string, id: string): RecordNav | null => {
      const list = recordLists[modelRef.trim()]
      if (!list?.length || !id) return null
      const index = list.indexOf(id)
      if (index < 0) return null
      return {
        index,
        total: list.length,
        prevId: index > 0 ? list[index - 1] : undefined,
        nextId: index < list.length - 1 ? list[index + 1] : undefined,
      }
    },
    [recordLists],
  )

  const setFormDirty = useCallback((key: string, dirty: boolean) => {
    const trimmed = key.trim()
    if (!trimmed) return
    if (dirty) dirtyKeysRef.current.add(trimmed)
    else dirtyKeysRef.current.delete(trimmed)
    setHasDirtyForms(dirtyKeysRef.current.size > 0)
  }, [])

  const guardDirtyAction = useCallback((run: () => void) => {
    if (dirtyKeysRef.current.size === 0) {
      run()
      return
    }
    void requestConfirm({
      title: translateOr(translate, ['k.form.unsaved_title'], 'Unsaved changes'),
      message: translateOr(translate, ['k.form.unsaved_message'], 'Discard unsaved changes?'),
      confirmLabel: translateOr(translate, ['k.form.discard'], 'Discard'),
      cancelLabel: translateOr(translate, ['k.form.cancel'], 'Cancel'),
      destructive: true,
    }).then((accepted) => {
      if (!accepted) return
      dirtyKeysRef.current.clear()
      setHasDirtyForms(false)
      run()
    })
  }, [])

  const selectedId = useCallback(
    (modelRef: string) => selected[modelRef.trim()] ?? '',
    [selected],
  )

  const applySelectRecord = useCallback((modelRef: string, recordId: string) => {
    const key = modelRef.trim()
    if (!key || !recordId) return
    setSelected((prev) => ({ ...prev, [key]: recordId }))
    setDialog(null)
    syncRecordInUrl(key, recordId)
  }, [])

  const clearRecord = useCallback(
    (modelRef: string) => {
      const key = modelRef.trim()
      if (!key) return
      guardDirtyAction(() => {
        setSelected((prev) => {
          if (!prev[key]) return prev
          const next = { ...prev }
          delete next[key]
          return next
        })
        setDialog((prev) => (prev?.modelRef === key ? null : prev))
        const fromUrl = readRecordFromUrl()
        if (fromUrl[key]) syncRecordInUrl(key, '')
      })
    },
    [guardDirtyAction],
  )

  const selectRecord = useCallback(
    (modelRef: string, recordId: string) => {
      const key = modelRef.trim()
      const id = recordId.trim()
      if (!key || !id) return
      guardDirtyAction(() => applySelectRecord(key, id))
    },
    [applySelectRecord, guardDirtyAction],
  )

  const setDialogRecord = useCallback(
    (modelRef: string, recordId: string, view?: string) => {
      setDialog({
        modelRef: modelRef.trim(),
        id: recordId.trim(),
        view: view?.trim() || undefined,
      })
    },
    [],
  )

  const openCreate = useCallback(
    (modelRef: string, options?: OpenCreateOptions) => {
      const key = modelRef.trim()
      if (!key) return
      guardDirtyAction(() => {
        setDialog({
          modelRef: key,
          id: '',
          view: options?.view?.trim() || undefined,
          mode: 'create',
          defaults: options?.defaults,
        })
      })
    },
    [guardDirtyAction],
  )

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

      guardDirtyAction(() => {
        if (open === 'inline') {
          if (inlineAvailable) applySelectRecord(key, recordId)
          return
        }

        if (open === 'navigate') {
          const app = options?.app?.trim()
          const screen =
            formScreenFromCatalogView(viewName) ?? formScreenFromCatalogView(options?.view)
          if (!app || !screen) {
            applySelectRecord(key, recordId)
            setDialogRecord(key, recordId, viewName)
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
                applySelectRecord(key, recordId)
                setDialogRecord(key, recordId, viewName)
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
          setDialogRecord(key, recordId, viewName)
          return
        }

        // auto: inline when a sibling form is mounted, else dialog
        if (inlineAvailable) {
          applySelectRecord(key, recordId)
          return
        }
        setDialogRecord(key, recordId, viewName)
      })
    },
    [
      applySelectRecord,
      guardDirtyAction,
      hasInlineForm,
      setDialogRecord,
    ],
  )

  const requestDialogClose = useCallback(() => {
    guardDirtyAction(() => setDialog(null))
  }, [guardDirtyAction])

  const forceDialogClose = useCallback(() => {
    setDialog(null)
  }, [])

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
      registerRecordList,
      recordNav,
      setFormDirty,
      hasDirtyForms,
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
      registerRecordList,
      recordNav,
      setFormDirty,
      hasDirtyForms,
    ],
  )

  return (
    <ScreenRecordContext.Provider value={value}>
      {children}
      <Dialog
        open={Boolean(dialog)}
        onOpenChange={(open) => {
          if (!open) requestDialogClose()
        }}
        className="max-w-3xl"
      >
        {dialog ? (
          <RecordDialogBody
            dialog={dialog}
            footer={footers[dialog.modelRef]}
            onClose={requestDialogClose}
            onDismiss={forceDialogClose}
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
  onDismiss,
}: {
  dialog: ScreenRecordDialog
  footer?: RecordDialogFooter
  onClose: () => void
  onDismiss: () => void
}) {
  const screenRecord = useScreenRecord()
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
  const nav = creating ? null : screenRecord.recordNav(dialog.modelRef, dialog.id)
  return (
    <>
      <DialogHeader className="flex shrink-0 flex-row items-center gap-2">
        <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
        <KRecordPager
          nav={nav}
          onNavigate={(id) =>
            screenRecord.openRecord(dialog.modelRef, id, {
              view: dialog.view,
              open: 'dialog',
            })
          }
        />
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
          onCancel={onDismiss}
          onsuccess={creating ? () => onDismiss() : undefined}
        />
      </DialogContent>
      {extra ? (
        <div className="shrink-0 border-t border-[var(--kg-border)] px-5 py-3">{extra}</div>
      ) : null}
    </>
  )
}