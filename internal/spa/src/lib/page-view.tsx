import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { Progress } from '@/components/ui/progress'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { KCollection, type KCollectionView } from '@/components/k/KCollection'
import { KOverview } from '@/components/k/KOverview'
import { KForm } from '@/components/k/KForm'
import { KHistoryPanel } from '@/components/k/KHistoryPanel'
import { KDutiesPanel } from '@/components/k/KDutiesPanel'
import { KTasksPanel } from '@/components/k/KTasksPanel'
import { KMapView } from '@/components/k/KMapView'
import { KRelationsPanel } from '@/components/k/KRelationsPanel'
import { KRecentPanel } from '@/components/k/KRecentPanel'
import { useKViewActions } from '@/components/k/KViewActions'
import type { KCollectionItemClick, KCollectionItemOpen } from '@/components/k/k-collection-click'
import { fetchModelViews, type ModelLayoutNode, type ModelView } from '@/lib/model-client'
import { useSpecRevision } from '@/lib/spec-refresh'
import { COMPACT_LAYOUT_QUERY, useMediaQuery } from '@/lib/media-query'
import {
  layoutComponentIds,
  RelationsPageHeaderAction,
  usePageChromeOptional,
} from '@/lib/page-chrome'

function parseItemOpen(raw?: string | null): KCollectionItemOpen | undefined {
  const v = raw?.trim().toLowerCase()
  if (v === 'auto' || v === 'inline' || v === 'dialog' || v === 'navigate') return v
  return undefined
}

export function buildItemClickFromSpec(spec: ModelView): {
  click?: KCollectionItemClick
  open?: KCollectionItemOpen
} {
  const open = parseItemOpen(spec.itemOpen)
  if (spec.itemClick === 'none') {
    return { click: 'none', open }
  }
  if (spec.itemForm?.trim()) {
    return {
      click: { action: 'openForm', form: spec.itemForm.trim(), ...(open ? { open } : {}) },
      open,
    }
  }
  return { click: undefined, open }
}

const collectionViews = new Set<KCollectionView>(['table', 'kanban', 'chart', 'pivot', 'simple', 'map', 'calendar'])

type PageView = { app: string; view: string }

const PageViewContext = createContext<PageView>({ app: '', view: '' })
const StickyFormIdsContext = createContext<Set<string>>(new Set<string>())

/** ViewHost sets this to the menu's view name while a page is mounted. */
export function PageViewProvider({ app, view, children }: PageView & { children: ReactNode }) {
  return <PageViewContext.Provider value={{ app, view }}>{children}</PageViewContext.Provider>
}

export function usePageView(): PageView {
  return useContext(PageViewContext)
}

export type SpecScreenOverride = { headerExtra?: ReactNode }

const SpecScreenOverridesContext = createContext<Record<string, SpecScreenOverride>>({})

/** Optional chrome for spec `components[].id` (e.g. inbox list actions). */
export function SpecScreenOverridesProvider({
  value,
  children,
}: {
  value: Record<string, SpecScreenOverride>
  children: ReactNode
}) {
  return (
    <SpecScreenOverridesContext.Provider value={value}>{children}</SpecScreenOverridesContext.Provider>
  )
}

function trackSize(node: ModelLayoutNode, row: boolean): string {
  if (node.size) return node.size
  if (!row) return 'auto'
  const span = node.span && node.span > 0 ? node.span : 1
  return `minmax(0, ${span}fr)`
}

const PANE_ANIMATION_TRANSITION = { duration: 0.3, ease: [0.22, 1, 0.36, 1] as const }

function trackWeight(node: ModelLayoutNode): number {
  const fr = node.size?.trim().match(/^(\d+(?:\.\d+)?)fr$/)
  if (fr) return Number(fr[1])
  if (node.span && node.span > 0) return node.span
  return 1
}

function layoutStorageKey(app: string, view: string, path: string): string {
  return `kaizengo:layout:${app}.${view}:${path}`
}

function readStoredWeights(key: string, count: number): number[] | null {
  try {
    const raw = sessionStorage.getItem(key) ?? localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length !== count) return null
    const weights = parsed.map((n) => Number(n))
    if (weights.some((n) => !Number.isFinite(n) || n <= 0)) return null
    return weights
  } catch {
    return null
  }
}

function writeStoredWeights(key: string, weights: number[]) {
  const raw = JSON.stringify(weights)
  try {
    localStorage.setItem(key, raw)
  } catch {
    /* ignore quota */
  }
}

/** Renders a screen layout tree: nested rows and columns, sized by span or size. */
export function ScreenLayout({ layout }: { layout: ModelLayoutNode }) {
  return <LayoutFrame node={layout} path="root" />
}

function LayoutFrame({ node, path }: { node: ModelLayoutNode; path: string }) {
  const chrome = usePageChromeOptional()
  const stickyFormIds = useContext(StickyFormIdsContext)
  if (node.component) {
    return <SpecScreen id={node.component} />
  }
  const allItems = node.items ?? []
  const row = (node.direction ?? 'column') === 'row'
  const resizable = Boolean(node.resizable) && allItems.length >= 2
  if (resizable) {
    return <ResizableTracks items={allItems} row={row} path={path} />
  }
  const items = allItems.filter((child) => {
    if (!child.component?.trim()) return true
    return !chrome?.isSlotCollapsed(child.component)
  })
  const template = items.map((child) => trackSize(child, row)).join(' ') || (row ? 'minmax(0, 1fr)' : 'auto')
  const style = { '--kg-layout-cols': template } as CSSProperties
  return (
    <div className="kg-layout-grid" data-direction={row ? 'row' : 'column'} style={style}>
      {items.map((child, i) => (
        <div
          key={child.component || `${path}.${i}`}
          className={`min-w-0${child.component && stickyFormIds.has(child.component) ? ' kg-sticky-form' : ''}`}
        >
          <LayoutFrame node={child} path={`${path}.${i}`} />
        </div>
      ))}
    </div>
  )
}

function ResizableTracks({
  items,
  row,
  path,
}: {
  items: ModelLayoutNode[]
  row: boolean
  path: string
}) {
  const { app, view } = usePageView()
  const chrome = usePageChromeOptional()
  const stickyFormIds = useContext(StickyFormIdsContext)
  const reduceMotion = useReducedMotion()
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY)
  const storageKey = layoutStorageKey(app, view, path)
  const defaults = useMemo(() => items.map(trackWeight), [items])
  const [weights, setWeights] = useState(() => readStoredWeights(storageKey, items.length) ?? defaults)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{
    index: number
    otherIndex: number
    start: number
    left: number
    right: number
    size: number
  } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const horizontal = row && !compact
  const transition = reduceMotion || dragging ? { duration: 0 } : PANE_ANIMATION_TRANSITION

  useEffect(() => {
    const stored = readStoredWeights(storageKey, items.length)
    setWeights(stored ?? defaults)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, items.length])

  const onPointerDown = useCallback(
    (index: number, otherIndex: number, e: ReactPointerEvent<HTMLButtonElement>) => {
      const box = rootRef.current?.getBoundingClientRect()
      if (!box) return
      e.preventDefault()
      setDragging(true)
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = {
        index,
        otherIndex,
        start: row ? e.clientX : e.clientY,
        left: weights[index],
        right: weights[otherIndex],
        size: row ? box.width : box.height,
      }
    },
    [row, weights],
  )

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const state = drag.current
      if (!state || state.size <= 0) return
      const pos = row ? e.clientX : e.clientY
      const pair = state.left + state.right
      const min = pair * 0.18
      let nextLeft = state.left + ((pos - state.start) / state.size) * pair
      nextLeft = Math.min(pair - min, Math.max(min, nextLeft))
      const nextRight = pair - nextLeft
      setWeights((prev) => {
        const next = [...prev]
        next[state.index] = nextLeft
        next[state.otherIndex] = nextRight
        return next
      })
    },
    [row],
  )

  const endDrag = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!drag.current) return
      drag.current = null
      setDragging(false)
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      setWeights((current) => {
        writeStoredWeights(storageKey, current)
        return current
      })
    },
    [storageKey],
  )

  const reset = useCallback(() => {
    setWeights(defaults)
    writeStoredWeights(storageKey, defaults)
  }, [defaults, storageKey])

  const isSlotCollapsed = (node: ModelLayoutNode): boolean =>
    Boolean(node.component && chrome?.isSlotCollapsed(node.component))
  const visibleTracks = items
    .map((child, index) => ({ child, index }))
    .filter(({ child }) => !isSlotCollapsed(child))
  const template = visibleTracks
    .map(({ child, index }) => `minmax(0, ${weights[index] ?? trackWeight(child)}fr)`)
    .join(' ')
  const style = { '--kg-tracks': template } as CSSProperties

  return (
    <div
      ref={rootRef}
      style={style}
      className="kg-resizable-tracks relative"
      data-direction={row ? 'row' : 'column'}
    >
      <AnimatePresence initial={false}>
        {visibleTracks.map(({ child, index: i }, visiblePosition) => {
          const weight = weights[i] ?? trackWeight(child)
          const nextTrack = visibleTracks[visiblePosition + 1]
          const stickyForm = Boolean(child.component && stickyFormIds.has(child.component))
          return (
            <motion.div
              key={child.component || `${path}.${i}`}
              className={`relative min-h-0 min-w-0${stickyForm ? ' kg-sticky-form' : ''}`}
              initial={
                horizontal
                  ? { flexGrow: 0, opacity: 0 }
                  : { height: 0, opacity: 0 }
              }
              animate={
                horizontal
                  ? { flexGrow: weight, opacity: 1 }
                  : { height: 'auto', opacity: 1 }
              }
              exit={
                horizontal
                  ? { flexGrow: 0, opacity: 0 }
                  : { height: 0, opacity: 0 }
              }
              transition={transition}
              style={
                horizontal
                  ? {
                      flexBasis: 0,
                      flexShrink: 1,
                      minWidth: 0,
                      minHeight: 0,
                    }
                  : {
                      width: '100%',
                      overflow: 'hidden',
                    }
              }
            >
              <div className="min-h-0 min-w-0 overflow-hidden">
                <LayoutFrame node={child} path={`${path}.${i}`} />
              </div>
              {nextTrack ? (
                <motion.button
                  type="button"
                  className={
                    row
                      ? 'kg-resizable-handle absolute top-0 right-[-8px] z-20 h-full w-2 cursor-col-resize border-0 bg-transparent p-0 hover:bg-[var(--kg-primary)]/25'
                      : 'kg-resizable-handle absolute bottom-[-8px] left-0 z-20 h-2 w-full cursor-row-resize border-0 bg-transparent p-0 hover:bg-[var(--kg-primary)]/25'
                  }
                  aria-labelledby={labelId}
                  aria-orientation={row ? 'vertical' : 'horizontal'}
                  role="separator"
                  onPointerDown={(e) => onPointerDown(i, nextTrack.index, e)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onDoubleClick={reset}
                />
              ) : null}
            </motion.div>
          )
        })}
      </AnimatePresence>
      <span id={labelId} className="sr-only">
        Resize layout
      </span>
    </div>
  )
}

type SideSlotMeta = {
  id: string
  kind: 'relations' | 'history' | 'duties' | 'tasks' | 'recent'
  label?: string | null
  labelKey?: string | null
}

/** Loads the current page's layout tree and renders it. */
export function SpecLayout() {
  const { app, view } = usePageView()
  const specRevision = useSpecRevision()
  const [layout, setLayout] = useState<ModelLayoutNode | null>(null)
  const [sideSlots, setSideSlots] = useState<SideSlotMeta[]>([])
  const [stickyFormIds, setStickyFormIds] = useState<Set<string>>(() => new Set())
  const [error, setError] = useState('')
  const pageKey = app && view ? `${app}.${view}` : ''
  const loadedKeyRef = useRef('')

  useEffect(() => {
    if (!app || !view) {
      setError('This page has no view domain')
      return
    }
    let cancelled = false
    const pageChanged = loadedKeyRef.current !== pageKey
    loadedKeyRef.current = pageKey
    setError('')
    if (pageChanged) {
      setLayout(null)
      setSideSlots([])
      setStickyFormIds(new Set())
    }
    fetchModelViews(app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((item) => item.name === view && item.kind === 'screen') ?? null
        if (!found?.layout) {
          setError(`View ${app}.${view} has no layout`)
          return
        }
        const nextLayout = found.layout
        const ids = layoutComponentIds(nextLayout)
        const slots: SideSlotMeta[] = []
        const forms = new Set<string>()
        for (const id of ids) {
          const comp = views.find((item) => item.name === `${view}.${id}`)
          if (!comp) continue
          if (comp.kind === 'form') forms.add(id)
          if (comp.kind !== 'relations' && comp.kind !== 'history' && comp.kind !== 'duties' && comp.kind !== 'tasks' && comp.kind !== 'recent') continue
          slots.push({
            id,
            kind:
              comp.kind === 'history'
                ? 'history'
                : comp.kind === 'duties'
                  ? 'duties'
                  : comp.kind === 'tasks'
                    ? 'tasks'
                    : comp.kind === 'recent'
                      ? 'recent'
                      : 'relations',
            label: comp.label,
            labelKey: comp.labelKey,
          })
        }
        startTransition(() => {
          setLayout(nextLayout)
          setStickyFormIds(forms)
          setSideSlots(slots)
        })
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [app, view, pageKey, specRevision])

  if (error) return <p className="text-sm text-[var(--kg-danger)]">{error}</p>
  if (!layout || !pageKey) {
    return (
      <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
        <Progress indeterminate className="w-48 max-w-full" />
      </div>
    )
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {sideSlots.map((slot) =>
        slot.kind === 'history' ? (
          <RelationsPageHeaderAction
            key={slot.id}
            slotId={slot.id}
            label={slot.label}
            labelKey={slot.labelKey}
            actionIdPrefix="history"
            tone="yellow"
            expandKey="k.history.show"
            expandFallback="Show history panel"
            collapseKey="k.history.hide"
            collapseFallback="Hide history panel"
          />
        ) : slot.kind === 'duties' ? (
          <RelationsPageHeaderAction
            key={slot.id}
            slotId={slot.id}
            label={slot.label}
            labelKey={slot.labelKey}
            actionIdPrefix="duties"
            tone="blue"
            expandKey="k.duties.show"
            expandFallback="Show duties panel"
            collapseKey="k.duties.hide"
            collapseFallback="Hide duties panel"
          />
        ) : slot.kind === 'tasks' ? (
          <RelationsPageHeaderAction
            key={slot.id}
            slotId={slot.id}
            label={slot.label}
            labelKey={slot.labelKey}
            actionIdPrefix="tasks"
            tone="teal"
            expandKey="k.tasks.show"
            expandFallback="Show tasks panel"
            collapseKey="k.tasks.hide"
            collapseFallback="Hide tasks panel"
          />
        ) : (
          <RelationsPageHeaderAction
            key={slot.id}
            slotId={slot.id}
            label={slot.label}
            labelKey={slot.labelKey}
            tone="blue"
          />
        ),
      )}
      <StickyFormIdsContext.Provider value={stickyFormIds}>
        <ScreenLayout layout={layout} />
      </StickyFormIdsContext.Provider>
    </div>
  )
}

/**
 * Renders one collection or form from the page spec (`components[].id`).
 * The page stays compiled; an admin edits that component's layout and model.
 */
export function SpecScreen({ id }: { id: string }) {
  const { app, view } = usePageView()
  const specRevision = useSpecRevision()
  const screenOverrides = useContext(SpecScreenOverridesContext)
  const [spec, setSpec] = useState<ModelView | null>(null)
  const [error, setError] = useState('')
  const screen = view && id ? `${view}.${id}` : ''
  const loadedScreenRef = useRef('')

  useEffect(() => {
    if (!app || !view) {
      setError('This page has no view domain')
      return
    }
    if (!id.trim()) {
      setError('SpecScreen requires an id')
      return
    }
    let cancelled = false
    const screenKey = `${app}\0${screen}`
    const screenChanged = loadedScreenRef.current !== screenKey
    loadedScreenRef.current = screenKey
    setError('')
    if (screenChanged) setSpec(null)
    fetchModelViews(app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((item) => item.name === screen) ?? null
        if (!found) setError(`No component ${app}.${screen} (add components[].id in the view spec)`)
        startTransition(() => setSpec(found))
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [app, view, id, screen, specRevision])

  if (error) return <p className="text-sm text-[var(--kg-danger)]">{error}</p>
  if (!spec) {
    return (
      <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
        <Progress indeterminate className="w-48 max-w-full" />
      </div>
    )
  }
  const modelRef = `${app}.${spec.model}`
  if (spec.kind === 'form') {
    return <KForm model={modelRef} view={spec.name} viewActions={spec.actions ?? undefined} />
  }
  if (spec.kind === 'relations') {
    return <KRelationsPanel app={app} spec={spec} parentModelRef={modelRef} />
  }
  if (spec.kind === 'history') {
    return <KHistoryPanel app={app} spec={spec} parentModelRef={modelRef} />
  }
  if (spec.kind === 'duties') {
    return <KDutiesPanel app={app} spec={spec} parentModelRef={modelRef} />
  }
  if (spec.kind === 'tasks') {
    return <KTasksPanel app={app} spec={spec} parentModelRef={modelRef} />
  }
  if (spec.kind === 'recent') {
    return <KRecentPanel app={app} spec={spec} parentModelRef={modelRef} />
  }
  if (spec.kind === 'map') {
    return <KMapView app={app} spec={spec} />
  }
  if (spec.kind === 'overview') {
    return <KOverview app={app} spec={spec} />
  }
  const modes = (spec.views ?? []).filter((item): item is KCollectionView =>
    collectionViews.has(item as KCollectionView),
  )
  const preferred = collectionViews.has(spec.defaultView as KCollectionView)
    ? (spec.defaultView as KCollectionView)
    : undefined
  const groupBy = spec.groupBy?.[0]
  const itemClick = buildItemClickFromSpec(spec)
  return (
    <SpecCollection
      app={app}
      spec={spec}
      modelRef={modelRef}
      preferred={preferred}
      modes={modes}
      groupBy={groupBy}
      itemClick={itemClick.click}
      itemOpen={itemClick.open}
      headerExtra={screenOverrides[id]?.headerExtra}
    />
  )
}

function SpecCollection({
  app,
  spec,
  modelRef,
  preferred,
  modes,
  groupBy,
  itemClick,
  itemOpen,
  headerExtra,
}: {
  app: string
  spec: ModelView
  modelRef: string
  preferred: KCollectionView | undefined
  modes: KCollectionView[]
  groupBy?: string
  itemClick?: import('@/components/k/k-collection-click').KCollectionItemClick
  itemOpen?: import('@/components/k/k-collection-click').KCollectionItemOpen
  headerExtra?: ReactNode
}) {
  const { renderForRecord } = useKViewActions(app, spec.actions)
  const hasCalendar = preferred === 'calendar' || modes.includes('calendar')
  return (
    <KCollection
      model={modelRef}
      screen={spec.name}
      paginated={preferred === 'simple' ? { pageSize: 8 } : hasCalendar ? false : true}
      searchable={preferred !== 'simple'}
      views={modes.length ? modes : undefined}
      defaultView={preferred}
      groupByField={groupBy}
      itemClick={itemClick}
      itemOpen={itemOpen}
      headerExtra={headerExtra}
      actions={(row) => renderForRecord(row as Record<string, unknown>, 'row')}
    />
  )
}
