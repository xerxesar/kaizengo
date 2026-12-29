import { createContext, useContext, type ReactElement, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { cn } from '@/lib/utils'

export type TreeExpandState = {
  isOpen: (id: string, defaultOpen?: boolean) => boolean
  toggle: (id: string, defaultOpen?: boolean) => void
}

export type TreeNode<T = unknown> = {
  id: string
  label: string
  meta?: string
  data?: T
  children?: TreeNode<T>[]
  defaultOpen?: boolean
}

const treeItemClass =
  'flex w-full items-center gap-2 border-b border-[var(--kg-border)] px-5 py-3 text-left text-sm text-[var(--kg-text)] outline-none hover:bg-[var(--kg-surface-hover)] data-selected:border-l-[3px] data-selected:border-l-[var(--kg-primary)] data-selected:bg-[var(--kg-primary-subtle)] data-selected:text-[var(--kg-primary)]'

export type TreeViewProps<T> = {
  nodes: TreeNode<T>[]
  selectedId?: string
  onSelect?: (node: TreeNode<T>) => void
  /** Also call onSelect when clicking a node that has children (it still toggles). */
  selectParents?: boolean
  className?: string
  renderMeta?: (node: TreeNode<T>) => ReactNode
  /** Right-click menu content for a node (built by KTreeView or app code). */
  renderNodeContextMenu?: (node: TreeNode<T>) => ReactNode
  /** Expand/collapse (from {@link useTreeExpandUrlState} or KTreeView). */
  expand: TreeExpandState
}

const ExpandContext = createContext<TreeExpandState | null>(null)

function NodeRow<T>({
  node,
  depth,
  selectedId,
  onSelect,
  selectParents,
  renderMeta,
  renderNodeContextMenu,
}: {
  node: TreeNode<T>
  depth: number
  selectedId?: string
  onSelect?: (node: TreeNode<T>) => void
  selectParents?: boolean
  renderMeta?: (node: TreeNode<T>) => ReactNode
  renderNodeContextMenu?: (node: TreeNode<T>) => ReactNode
}) {
  const expand = useContext(ExpandContext)!
  const hasChildren = Boolean(node.children?.length)
  const open = expand.isOpen(node.id, node.defaultOpen)

  const rowButton = (
    <button
      type="button"
      className={cn(treeItemClass, selectedId === node.id && 'data-selected')}
      style={{ paddingLeft: `calc(1.25rem + ${depth} * 1rem)` }}
      data-selected={selectedId === node.id ? '' : undefined}
      onClick={() => {
        if (hasChildren) {
          expand.toggle(node.id, node.defaultOpen)
          if (selectParents) onSelect?.(node)
        } else {
          onSelect?.(node)
        }
      }}
    >
      {hasChildren ? (
        <span className="inline-flex" aria-hidden>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      ) : (
        <span className="w-3.5" />
      )}
      <span className="min-w-0 flex-1 truncate text-left">{node.label}</span>
      {renderMeta?.(node) ??
        (node.meta ? <span className="text-xs text-[var(--kg-text-muted)]">{node.meta}</span> : null)}
    </button>
  )

  const menu = renderNodeContextMenu?.(node)

  return (
    <div>
      {menu ? (
        <ContextMenu>
          <ContextMenuTrigger asChild>{rowButton as ReactElement}</ContextMenuTrigger>
          {menu}
        </ContextMenu>
      ) : (
        rowButton
      )}
      {hasChildren && open
        ? node.children!.map((child) => (
            <NodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              onSelect={onSelect}
              selectParents={selectParents}
              renderMeta={renderMeta}
              renderNodeContextMenu={renderNodeContextMenu}
            />
          ))
        : null}
    </div>
  )
}

export function TreeView<T>({
  nodes,
  selectedId,
  onSelect,
  selectParents,
  className,
  renderMeta,
  renderNodeContextMenu,
  expand,
}: TreeViewProps<T>) {
  return (
    <ExpandContext.Provider value={expand}>
      <div className={cn('border border-[var(--kg-border)] bg-[var(--kg-surface)]', className)}>
        {nodes.map((node) => (
          <NodeRow
            key={node.id}
            node={node}
            depth={0}
            selectedId={selectedId}
            onSelect={onSelect}
            selectParents={selectParents}
            renderMeta={renderMeta}
            renderNodeContextMenu={renderNodeContextMenu}
          />
        ))}
      </div>
    </ExpandContext.Provider>
  )
}