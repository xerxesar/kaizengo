import { useEffect, useMemo, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Progress } from '@/components/ui/progress'
import { KAppStatus, KCollection, KTreeView, useUrlStringParam, type Domain } from '@/k'
import {
  listStorageBuckets,
  listStorageFolders,
  t,
  type StorageBucket,
  type StorageFolder,
  type TreeNode,
} from '@/lib'
import { buildFolderTree, indexTree, type FolderNodeData } from '../lib/tree'

type FilterNodeData = FolderNodeData | null

export default function FileListPage() {
  const [buckets, setBuckets] = useState<StorageBucket[]>([])
  const [folders, setFolders] = useState<StorageFolder[]>([])
  const [loadingTree, setLoadingTree] = useState(true)
  const [treeError, setTreeError] = useState('')
  const [selectedId, setSelectedId] = useUrlStringParam('folder')

  useEffect(() => {
    let cancelled = false
    void Promise.all([listStorageBuckets(), listStorageFolders()])
      .then(([nextBuckets, nextFolders]) => {
        if (cancelled) return
        setBuckets(nextBuckets)
        setFolders(nextFolders)
      })
      .catch((e: unknown) => {
        if (!cancelled) setTreeError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoadingTree(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const folderTree = useMemo(() => buildFolderTree(buckets, folders), [buckets, folders])
  const tree: TreeNode<FilterNodeData>[] = [
    {
      id: 'all',
      label: t('storage.menu.all_files'),
      data: null,
      defaultOpen: true,
      children: folderTree,
    },
  ]
  const nodeIndex = useMemo(() => indexTree(tree), [folderTree])
  const selectedNode = selectedId ? (nodeIndex.get(selectedId) ?? null) : null
  const selectedData = selectedNode?.data ?? null

  const fixedDomain = useMemo<Domain>(() => {
    if (!selectedData) return []
    const bucketName = selectedData.bucket.name
    if (!selectedData.path) return [['bucket', '=', bucketName]]
    return [
      '&',
      ['bucket', '=', bucketName],
      '|',
      ['folderPath', '=', selectedData.path],
      ['folderPath', 'like', `${selectedData.path}/%`],
    ]
  }, [selectedData])

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)]">
        <aside className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4 lg:self-start">
          <h2 className="text-sm font-semibold text-[var(--kg-text)]">
            {t('storage.files.filter_title')}
          </h2>
          {treeError ? <Alert variant="danger">{treeError}</Alert> : null}
          {loadingTree ? <Progress indeterminate className="w-full" /> : null}
          <KTreeView
            nodes={tree}
            selectedId={selectedId || 'all'}
            onSelect={(node) => setSelectedId(node.id === 'all' ? '' : node.id)}
            selectParents
            contextMenu={false}
          />
        </aside>

        <main className="min-w-0">
          <KCollection
            query="storage.files"
            screen="FileList.list"
            title={t('storage.menu.all_files')}
            paginated
            searchable
            fixedDomain={fixedDomain}
            emptyMessage={t('storage.empty')}
          />
        </main>
      </div>
      <KAppStatus />
    </>
  )
}
