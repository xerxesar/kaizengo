import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { ModelLayoutNode } from '@/lib/model-client'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { LayoutContext } from '@/lib/layout-context'

type PageChromeContextValue = {
  pageKey: string
  isSlotCollapsed: (slotId: string) => boolean
  setSlotCollapsed: (slotId: string, collapsed: boolean) => void
  setHeaderAction: (actionId: string, node: ReactNode | null) => void
}

const PageChromeContext = createContext<PageChromeContextValue | null>(null)

function collapsedStorageKey(pageKey: string, slotId: string): string {
  return `kaizengo:page-collapsed:${pageKey}:${slotId}`
}

function readSlotCollapsed(pageKey: string, slotId: string): boolean {
  try {
    const raw = sessionStorage.getItem(collapsedStorageKey(pageKey, slotId))
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

function writeSlotCollapsed(pageKey: string, slotId: string, collapsed: boolean) {
  try {
    sessionStorage.setItem(collapsedStorageKey(pageKey, slotId), collapsed ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export function PageChromeProvider({
  pageKey,
  children,
}: {
  pageKey: string
  children: ReactNode
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => ({}))
  const [headerActions, setHeaderActions] = useState<Record<string, ReactNode>>({})

  const isSlotCollapsed = useCallback(
    (slotId: string) => collapsed[slotId] ?? readSlotCollapsed(pageKey, slotId),
    [collapsed, pageKey],
  )

  const setSlotCollapsed = useCallback(
    (slotId: string, value: boolean) => {
      writeSlotCollapsed(pageKey, slotId, value)
      setCollapsed((prev) => ({ ...prev, [slotId]: value }))
    },
    [pageKey],
  )

  const setHeaderAction = useCallback((actionId: string, node: ReactNode | null) => {
    setHeaderActions((prev) => {
      if (!node) {
        if (!(actionId in prev)) return prev
        const next = { ...prev }
        delete next[actionId]
        return next
      }
      return { ...prev, [actionId]: node }
    })
  }, [])

  const value = useMemo(
    () => ({
      pageKey,
      isSlotCollapsed,
      setSlotCollapsed,
      setHeaderAction,
    }),
    [pageKey, isSlotCollapsed, setSlotCollapsed, setHeaderAction],
  )

  const actionEntries = useMemo(
    () => Object.entries(headerActions).sort(([a], [b]) => a.localeCompare(b)),
    [headerActions],
  )

  return (
    <PageChromeContext.Provider value={value}>
      <LayoutPageActionsSync actionEntries={actionEntries} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </PageChromeContext.Provider>
  )
}

/** Renders registered page actions in the shell title header (`Layout` actions slot). */
function LayoutPageActionsSync({
  actionEntries,
}: {
  actionEntries: [string, ReactNode][]
}) {
  const layout = useContext(LayoutContext)
  const toolbar = useMemo(() => {
    if (!actionEntries.length) return null
    return (
      <div
        className="flex flex-wrap items-center justify-end gap-2"
        role="toolbar"
        aria-label="Page actions"
      >
        {actionEntries.map(([id, node]) => (
          <span key={id} className="inline-flex">
            {node}
          </span>
        ))}
      </div>
    )
  }, [actionEntries])

  useEffect(() => {
    if (!layout) return
    layout.setActions(toolbar)
    return () => layout.setActions(null)
  }, [layout, toolbar])

  return null
}

export function usePageChrome(): PageChromeContextValue {
  const ctx = useContext(PageChromeContext)
  if (!ctx) throw new Error('usePageChrome() requires <PageChromeProvider>')
  return ctx
}

export function usePageChromeOptional(): PageChromeContextValue | null {
  return useContext(PageChromeContext)
}

/** Register a control in the page actions toolbar (cleared on unmount). */
export function useRegisterPageHeaderAction(actionId: string, node: ReactNode | null) {
  const ctx = usePageChromeOptional()
  useEffect(() => {
    if (!ctx) return
    ctx.setHeaderAction(actionId, node)
    return () => ctx.setHeaderAction(actionId, null)
  }, [ctx, actionId, node])
}

export function RelationsPageHeaderAction({
  slotId,
  label,
  labelKey,
}: {
  slotId: string
  label?: string | null
  labelKey?: string | null
}) {
  const chrome = usePageChromeOptional()
  const i18n = getI18n()
  const title = translateOr(i18n.t, [labelKey ?? ''], label?.trim() || 'Related')
  const collapsed = chrome ? chrome.isSlotCollapsed(slotId) : false
  const toggleLabel = collapsed
    ? translateOr(i18n.t, ['k.relations.expand'], 'Show related panel')
    : translateOr(i18n.t, ['k.relations.collapse'], 'Hide related panel')

  const node = chrome ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1.5"
      aria-expanded={!collapsed}
      aria-label={toggleLabel}
      onClick={() => chrome.setSlotCollapsed(slotId, !collapsed)}
    >
      {collapsed ? (
        <PanelRightOpen className="h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <PanelRightClose className="h-4 w-4 shrink-0" aria-hidden />
      )}
      <span className="max-w-[12rem] truncate">{title}</span>
    </Button>
  ) : null

  useRegisterPageHeaderAction(`relations:${slotId}`, node)
  return null
}

export function layoutComponentIds(node: ModelLayoutNode): string[] {
  if (node.component?.trim()) return [node.component.trim()]
  return (node.items ?? []).flatMap(layoutComponentIds)
}