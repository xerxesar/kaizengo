import { buildKContextMenuItems, type KContextMenuItem } from '@/k'
import { confirmDelete } from '@/lib/confirm'
import type { TreeNode } from '@/components/ui/tree-view'
import type { DefinitionKind, DefinitionLeaf } from './definitionKeys'

export type DefinitionTreeMenuHandlers = {
  openLeaf: (leaf: DefinitionLeaf) => void
  addInApp: (app: string) => void
  duplicateLeaf: (leaf: DefinitionLeaf) => void
  deleteLeaf: (leaf: DefinitionLeaf) => void | Promise<void>
}

export function definitionTreeContextMenuItems(
  kind: DefinitionKind,
  node: TreeNode<DefinitionLeaf>,
  handlers: DefinitionTreeMenuHandlers,
): KContextMenuItem[] {
  const leaf = node.data
  if (leaf?.kind === kind) {
    return buildKContextMenuItems(node, {
      defaults: { new: false },
      onEdit: () => handlers.openLeaf(leaf),
      onDuplicate: () => handlers.duplicateLeaf(leaf),
      onDelete: async () => {
        const subject = leaf.name || node.label
        if (!(await confirmDelete(subject))) return
        await handlers.deleteLeaf(leaf)
      },
    })
  }
  if (!leaf && node.id.startsWith('app:')) {
    const app = node.id.slice('app:'.length)
    return buildKContextMenuItems(node, {
      defaults: { edit: false, duplicate: false, delete: false },
      onNew: () => handlers.addInApp(app),
    })
  }
  return []
}