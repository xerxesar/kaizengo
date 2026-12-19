import {
  createContext,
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
import { KCollection, type KCollectionView } from '@/components/k/KCollection'
import { KForm } from '@/components/k/KForm'
import { KRelationsPanel } from '@/components/k/KRelationsPanel'
import { useKViewActions } from '@/components/k/KViewActions'
import type { KCollectionItemClick, KCollectionItemOpen } from '@/components/k/k-collection-click'
import { fetchModelViews, type ModelLayoutNode, type ModelView } from '@/lib/model-client'
import {
  layoutComponentIds,
  PageChromeProvider,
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

const collectionViews = new Set<KCollectionView>(['table', 'kanban', 'chart', 'pivot', 'simple'])

type PageView = { app: string; view: string }

const PageViewContext = createContext<PageView>({ app: '', view: '' })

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

function trackSize(node: ModelLayoutNode): string {
  if (node.size) return node.size
  const span = node.span && node.span > 0 ? node.span : 1
  return `minmax(0, ${span}fr)`
}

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
  if (node.component) {
    if (chrome?.isSlotCollapsed(node.component)) return null
    return <SpecScreen id={node.component} />
  }
  const items = (node.items ?? []).filter((child) => {
    if (!child.component?.trim()) return true
    return !chrome?.isSlotCollapsed(child.component)
  })
  const row = (node.direction ?? 'column') === 'row'
  const resizable = Boolean(node.resizable) && items.length >= 2
  if (resizable) {
    return <ResizableTracks items={items} row={row} path={path} />
  }
  const template = items.map(trackSize).join(' ') || 'minmax(0, 1fr)'
  const style: CSSProperties = {
    display: 'grid',
    gap: 'var(--kg-layout-gap)',
    alignItems: 'start',
    minWidth: 0,
  }
  if (row) style.gridTemplateColumns = template
  else style.gridTemplateRows = template
  return (
    <div style={style}>
      {items.map((child, i) => (
        <div key={child.component || `${path}.${i}`} className="min-w-0">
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
  const storageKey = layoutStorageKey(app, view, path)
  const defaults = useMemo(() => items.map(trackWeight), [items])
  const [weights, setWeights] = useState(() => readStoredWeights(storageKey, items.length) ?? defaults)
  const drag = useRef<{ index: number; start: number; left: number; right: number; size: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const labelId = useId()

  useEffect(() => {
    const stored = readStoredWeights(storageKey, items.length)
    setWeights(stored ?? defaults)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, items.length])

  const onPointerDown = useCallback(
    (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
      const box = rootRef.current?.getBoundingClientRect()
      if (!box) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = {
        index,
        start: row ? e.clientX : e.clientY,
        left: weights[index],
        right: weights[index + 1],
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
        next[state.index + 1] = nextRight
        return next
      })
    },
    [row],
  )

  const endDrag = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!drag.current) return
      drag.current = null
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

  const template = weights.map((w) => `minmax(0, ${w}fr)`).join(' ')
  const style: CSSProperties = {
    display: 'grid',
    gap: row ? '0 8px' : '8px 0',
    alignItems: 'stretch',
    minWidth: 0,
    minHeight: 0,
  }
  if (row) style.gridTemplateColumns = template
  else style.gridTemplateRows = template

  return (
    <div ref={rootRef} style={style} className="relative">
      {items.map((child, i) => (
        <div key={child.component || `${path}.${i}`} className="relative min-h-0 min-w-0">
          <LayoutFrame node={child} path={`${path}.${i}`} />
          {i < items.length - 1 ? (
            <button
              type="button"
              className={
                row
                  ? 'absolute top-0 right-[-8px] z-20 h-full w-2 cursor-col-resize border-0 bg-transparent p-0 hover:bg-[var(--kg-primary)]/25'
                  : 'absolute bottom-[-8px] left-0 z-20 h-2 w-full cursor-row-resize border-0 bg-transparent p-0 hover:bg-[var(--kg-primary)]/25'
              }
              aria-labelledby={labelId}
              aria-orientation={row ? 'vertical' : 'horizontal'}
              role="separator"
              onPointerDown={(e) => onPointerDown(i, e)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onDoubleClick={reset}
            />
          ) : null}
        </div>
      ))}
      <span id={labelId} className="sr-only">
        Resize layout
      </span>
    </div>
  )
}

type RelationsSlotMeta = {
  id: string
  label?: string | null
  labelKey?: string | null
}

/** Loads the current page's layout tree and renders it. */
export function SpecLayout() {
  const { app, view } = usePageView()
  const [layout, setLayout] = useState<ModelLayoutNode | null>(null)
  const [relationsSlots, setRelationsSlots] = useState<RelationsSlotMeta[]>([])
  const [error, setError] = useState('')
  const pageKey = app && view ? `${app}.${view}` : ''

  useEffect(() => {
    if (!app || !view) {
      setError('This page has no view domain')
      return
    }
    let cancelled = false
    setError('')
    setLayout(null)
    setRelationsSlots([])
    fetchModelViews(app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((item) => item.name === view && item.kind === 'screen') ?? null
        if (!found?.layout) {
          setError(`View ${app}.${view} has no layout`)
          return
        }
        setLayout(found.layout)
        const ids = layoutComponentIds(found.layout)
        const relations: RelationsSlotMeta[] = []
        for (const id of ids) {
          const comp = views.find((item) => item.name === `${view}.${id}` && item.kind === 'relations')
          if (comp) {
            relations.push({
              id,
              label: comp.label,
              labelKey: comp.labelKey,
            })
          }
        }
        setRelationsSlots(relations)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [app, view])

  if (error) return <p className="text-sm text-[var(--kg-danger)]">{error}</p>
  if (!layout || !pageKey) {
    return (
      <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
        <Progress indeterminate className="w-48 max-w-full" />
      </div>
    )
  }
  return (
    <PageChromeProvider pageKey={pageKey}>
      {relationsSlots.map((slot) => (
        <RelationsPageHeaderAction
          key={slot.id}
          slotId={slot.id}
          label={slot.label}
          labelKey={slot.labelKey}
        />
      ))}
      <ScreenLayout layout={layout} />
    </PageChromeProvider>
  )
}

/**
 * Renders one collection or form from the page spec (`components[].id`).
 * The page stays compiled; an admin edits that component's layout and model.
 */
export function SpecScreen({ id }: { id: string }) {
  const { app, view } = usePageView()
  const screenOverrides = useContext(SpecScreenOverridesContext)
  const [spec, setSpec] = useState<ModelView | null>(null)
  const [error, setError] = useState('')
  const screen = view && id ? `${view}.${id}` : ''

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
    setError('')
    setSpec(null)
    fetchModelViews(app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((item) => item.name === screen) ?? null
        if (!found) setError(`No component ${app}.${screen} (add components[].id in the view spec)`)
        setSpec(found)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [app, view, id, screen])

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
  return (
    <KCollection
      model={modelRef}
      screen={spec.name}
      paginated={preferred === 'simple' ? { pageSize: 8 } : true}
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
