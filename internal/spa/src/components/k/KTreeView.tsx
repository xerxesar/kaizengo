import { useCallback, useMemo, type ReactNode } from 'react'
import { Progress } from '@/components/ui/progress'
import { TreeView, type TreeExpandState, type TreeNode, type TreeViewProps } from '@/components/ui/tree-view'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { buildKContextMenuItems, type KContextMenuOptions } from './context-menu'
import { renderKContextMenuItems } from './KContextMenu'
import { useTreeExpandUrlState, type TreeExpandUrlOptions } from './tree-url'

export type KTreeViewProps<T> = Omit<TreeViewProps<T>, 'expand'> & {
  loading?: boolean
  emptyMessage?: string
  emptyMessageKey?: string
  loadingClassName?: string
  emptyClassName?: string
  /** Right-click menu. Default: on when `onSelect` is set (maps to Edit on leaf nodes). Pass `false` to disable. */
  contextMenu?: false | boolean | KContextMenuOptions<TreeNode<T>>
  /** Sync expand state to URL (`treeOpen` / `treeClosed`). Default on; pass `false` to disable. */
  url?: boolean | TreeExpandUrlOptions
}

function resolveUrlOptions(url: KTreeViewProps<unknown>['url']): TreeExpandUrlOptions {
  if (url === false) return { url: false }
  if (url === true || url === undefined) return { url: true }
  return url
}

export function KTreeView<T>({
  loading,
  emptyMessage,
  emptyMessageKey,
  loadingClassName,
  emptyClassName,
  nodes,
  className,
  contextMenu,
  onSelect,
  url,
  selectedId,
  ...treeProps
}: KTreeViewProps<T>) {
  const expand = useTreeExpandUrlState(resolveUrlOptions(url))

  const handleSelect = useCallback(
    (node: TreeNode<T>) => {
      onSelect?.(node)
    },
    [onSelect],
  )

  const resolvedContextMenu = useMemo((): KContextMenuOptions<TreeNode<T>> | undefined => {
    if (contextMenu === false) return undefined
    const extra =
      contextMenu === true || contextMenu === undefined
        ? ({} as KContextMenuOptions<TreeNode<T>>)
        : contextMenu
    const inheritEdit = contextMenu === true || contextMenu === undefined
    const onEdit =
      extra.onEdit ??
      (inheritEdit && onSelect
        ? (node: TreeNode<T>) => {
            if (node.data !== undefined) handleSelect(node)
          }
        : undefined)
  return {
      ...extra,
      onEdit,
    }
  }, [contextMenu, handleSelect, onSelect])

  const renderNodeContextMenu = useCallback(
    (node: TreeNode<T>): ReactNode => {
      if (!resolvedContextMenu) return null
      const items = buildKContextMenuItems(node, resolvedContextMenu)
      return renderKContextMenuItems(items)
    },
    [resolvedContextMenu],
  )

  if (loading && !nodes.length) {
    return (
      <div className={cn('p-4', loadingClassName, className)}>
        <Progress indeterminate className="w-full max-w-[12rem]" />
      </div>
    )
  }

  if (!nodes.length) {
    const i18n = getI18n()
    const message =
      emptyMessageKey != null
        ? translateOr(i18n.t, [emptyMessageKey], emptyMessage ?? emptyMessageKey)
        : emptyMessage
    if (message) {
      return (
        <p className={cn('p-4 text-sm text-[var(--kg-text-muted)]', emptyClassName, className)}>{message}</p>
      )
    }
    return null
  }

  return (
    <TreeView
      nodes={nodes}
      className={className}
      expand={expand}
      renderNodeContextMenu={resolvedContextMenu ? renderNodeContextMenu : undefined}
      onSelect={onSelect ? handleSelect : undefined}
      selectedId={selectedId}
      {...treeProps}
    />
  )
}

export type { TreeNode, TreeExpandState }