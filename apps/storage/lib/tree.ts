import type { StorageBucket, StorageFolder, TreeNode } from '@/lib'

export type FolderNodeData = {
  bucket: StorageBucket
  folder?: StorageFolder
  path: string
}

export type FolderTreeNode = TreeNode<FolderNodeData>

function pruneEmptyChildren(nodes: FolderTreeNode[]) {
  for (const node of nodes) {
    if (!node.children) continue
    pruneEmptyChildren(node.children)
    if (node.children.length === 0) delete node.children
  }
}

function buildBucketChildren(bucket: StorageBucket, bucketFolders: StorageFolder[]): FolderTreeNode[] {
  const roots: FolderTreeNode[] = []
  const nodesByPath = new Map<string, FolderTreeNode>()
  const recordByPath = new Map<string, StorageFolder>()
  for (const folder of bucketFolders) recordByPath.set(folder.path, folder)

  const sorted = [...bucketFolders].sort((a, b) => a.path.localeCompare(b.path))
  for (const folder of sorted) {
    const segments = folder.path.split('/').filter(Boolean)
    if (segments.length === 0) continue
    let current = roots
    let prefix = ''
    for (const segment of segments) {
      prefix = prefix ? `${prefix}/${segment}` : segment
      let node = nodesByPath.get(prefix)
      if (!node) {
        const record = recordByPath.get(prefix)
        node = {
          id: record ? `folder:${record.id}` : `path:${bucket.id}:${prefix}`,
          label: record?.name?.trim() || segment,
          data: { bucket, folder: record, path: prefix },
          defaultOpen: true,
          children: [],
        }
        nodesByPath.set(prefix, node)
        current.push(node)
      }
      if (!node.children) node.children = []
      current = node.children
    }
  }
  pruneEmptyChildren(roots)
  return roots
}

export function buildFolderTree(
  buckets: StorageBucket[],
  folders: StorageFolder[],
): FolderTreeNode[] {
  const byBucket = new Map<string, StorageFolder[]>()
  for (const folder of folders) {
    const list = byBucket.get(folder.bucketId) ?? []
    list.push(folder)
    byBucket.set(folder.bucketId, list)
  }
  return buckets.map((bucket) => {
    const children = buildBucketChildren(bucket, byBucket.get(bucket.id) ?? [])
    return {
      id: `bucket:${bucket.id}`,
      label: bucket.displayName?.trim() || bucket.name,
      data: { bucket, path: '' },
      defaultOpen: true,
      children: children.length ? children : undefined,
    }
  })
}

export function indexTree<T>(nodes: TreeNode<T>[]): Map<string, TreeNode<T>> {
  const index = new Map<string, TreeNode<T>>()
  const visit = (items: TreeNode<T>[]) => {
    for (const node of items) {
      index.set(node.id, node)
      if (node.children) visit(node.children)
    }
  }
  visit(nodes)
  return index
}

export function folderNodeId(folderId: string): string {
  return `folder:${folderId}`
}
