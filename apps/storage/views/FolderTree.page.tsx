import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { showToast } from '@/components/ui/toast'
import { KAppStatus, KTreeView, useUrlStringParam } from '@/k'
import {
  Card,
  FormActions,
  Toolbar,
  listStorageBuckets,
  listStorageFolders,
  requestConfirm,
  t,
  type StorageBucket,
  type StorageFolder,
} from '@/lib'
import {
  createStorageFolder,
  deleteStorageFolder,
  updateStorageFolder,
} from '../lib/folders'
import { buildFolderTree, folderNodeId, indexTree, type FolderNodeData } from '../lib/tree'

export default function FolderTreePage() {
  const [buckets, setBuckets] = useState<StorageBucket[]>([])
  const [folders, setFolders] = useState<StorageFolder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useUrlStringParam('folder')

  const [modal, setModal] = useState<'create' | 'edit' | null>(null)
  const [formBucketId, setFormBucketId] = useState('')
  const [formParentPath, setFormParentPath] = useState('')
  const [formName, setFormName] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [nextBuckets, nextFolders] = await Promise.all([
        listStorageBuckets(),
        listStorageFolders(),
      ])
      setBuckets(nextBuckets)
      setFolders(nextFolders)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const tree = useMemo(() => buildFolderTree(buckets, folders), [buckets, folders])
  const nodeIndex = useMemo(() => indexTree(tree), [tree])
  const selectedNode = selectedId ? (nodeIndex.get(selectedId) ?? null) : null
  const selectedFolder = selectedNode?.data?.folder ?? null

  const parentOptions = useMemo(
    () =>
      folders
        .filter((folder) => folder.bucketId === formBucketId)
        .sort((a, b) => a.path.localeCompare(b.path)),
    [folders, formBucketId],
  )

  function openCreate(parent?: FolderNodeData | null) {
    const defaultBucket =
      parent?.bucket.id ||
      selectedNode?.data?.bucket.id ||
      buckets.find((bucket) => bucket.isDefault)?.id ||
      buckets[0]?.id ||
      ''
    const parentPath =
      parent?.path ?? (selectedNode?.data?.folder?.path ?? selectedNode?.data?.path ?? '')
    setFormBucketId(defaultBucket)
    setFormParentPath(parentPath)
    setFormName('')
    setFormDescription('')
    setFormError('')
    setModal('create')
  }

  function openEdit(folder: StorageFolder) {
    setFormName(folder.name)
    setFormDescription(folder.description ?? '')
    setFormError('')
    setModal('edit')
  }

  async function submitForm(event: FormEvent) {
    event.preventDefault()
    const name = formName.trim()
    if (modal === 'create' && !formBucketId) {
      setFormError(t('storage.folders.bucket_required'))
      return
    }
    if (!name) {
      setFormError(t('storage.folders.name_required'))
      return
    }
    setSaving(true)
    setFormError('')
    try {
      if (modal === 'create') {
        const path = formParentPath ? `${formParentPath}/${name}` : name
        const data = await createStorageFolder({
          bucketId: formBucketId,
          name,
          path,
          description: formDescription,
        })
        await load()
        setSelectedId(folderNodeId(data.storageCreateFolder.id))
        showToast(t('storage.folders.created'), 'success')
      } else if (modal === 'edit' && selectedFolder) {
        await updateStorageFolder({
          id: selectedFolder.id,
          name,
          description: formDescription,
        })
        await load()
        showToast(t('storage.folders.updated'), 'success')
      }
      setModal(null)
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function removeFolder(folder: StorageFolder) {
    const ok = await requestConfirm({
      title: t('storage.folders.delete_title'),
      message: t('storage.folders.delete_message', folder.path),
      confirmLabel: t('storage.folders.delete'),
      cancelLabel: t('storage.folders.cancel'),
      destructive: true,
    })
    if (!ok) return
    setError('')
    try {
      await deleteStorageFolder(folder.id)
      if (selectedFolder?.id === folder.id) setSelectedId('')
      await load()
      showToast(t('storage.folders.deleted'), 'success')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const selectedPath = selectedNode?.data?.path ?? ''
  const selectedBucket = selectedNode?.data?.bucket ?? null

  return (
    <>
      {error ? (
        <Alert variant="danger">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label="Dismiss"
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}

      <Toolbar
        start={
          <span className="text-sm font-medium text-[var(--kg-text-secondary)]">
            {t('storage.folders.count', String(folders.length))}
          </span>
        }
        end={
          <Button onClick={() => openCreate()} disabled={buckets.length === 0}>
            {t('storage.folders.new')}
          </Button>
        }
      />

      {loading && buckets.length === 0 ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="min-w-0">
            <KTreeView
              nodes={tree}
              selectedId={selectedId || undefined}
              loading={loading && tree.length === 0}
              onSelect={(node) => setSelectedId(node.id)}
              selectParents
              contextMenu={false}
            />
            {!loading && buckets.length === 0 ? (
              <p className="p-4 text-sm text-[var(--kg-text-muted)]">
                {t('storage.folders.empty')}
              </p>
            ) : null}
          </div>

          <div className="min-w-0">
            {!selectedNode || !selectedBucket ? (
              <Card title={t('storage.folders.details')}>
                <p className="text-sm text-[var(--kg-text-muted)]">
                  {t('storage.folders.select_hint')}
                </p>
              </Card>
            ) : (
              <Card title={selectedFolder?.name || selectedBucket.displayName || selectedBucket.name}>
                <dl className="grid gap-3 text-sm">
                  <div className="grid grid-cols-[6rem_1fr] gap-2">
                    <dt className="font-semibold text-[var(--kg-text-muted)]">
                      {t('storage.field.bucketName')}
                    </dt>
                    <dd className="min-w-0 break-words text-[var(--kg-text)]">
                      {selectedBucket.name}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[6rem_1fr] gap-2">
                    <dt className="font-semibold text-[var(--kg-text-muted)]">
                      {t('storage.field.path')}
                    </dt>
                    <dd className="min-w-0 break-all font-mono text-xs text-[var(--kg-text)]">
                      {selectedFolder?.path ?? (selectedPath || '/')}
                    </dd>
                  </div>
                  {selectedFolder ? (
                    <div className="grid grid-cols-[6rem_1fr] gap-2">
                      <dt className="font-semibold text-[var(--kg-text-muted)]">
                        {t('storage.field.description')}
                      </dt>
                      <dd className="min-w-0 break-words text-[var(--kg-text)]">
                        {selectedFolder.description || '—'}
                      </dd>
                    </div>
                  ) : selectedPath ? (
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--kg-text-muted)]">
                        {t('storage.folders.virtual')}
                      </p>
                    </div>
                  ) : null}
                </dl>

                <FormActions>
                  {selectedFolder ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => openEdit(selectedFolder)}
                      >
                        {t('storage.folders.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        onClick={() => void removeFolder(selectedFolder)}
                      >
                        {t('storage.folders.delete')}
                      </Button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    onClick={() => openCreate(selectedNode.data)}
                  >
                    {selectedPath
                      ? t('storage.folders.new_child')
                      : t('storage.folders.new')}
                  </Button>
                </FormActions>
              </Card>
            )}
          </div>
        </div>
      )}

      <Dialog
        open={modal !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setModal(null)
        }}
        className="max-w-xl"
      >
        <DialogHeader className="flex flex-row items-center justify-between gap-2">
          <DialogTitle>
            {modal === 'edit' ? t('storage.folders.edit') : t('storage.folders.new')}
          </DialogTitle>
        </DialogHeader>
        <DialogContent className="p-5">
          <form className="flex flex-col gap-3.5" onSubmit={(event) => void submitForm(event)}>
            {formError ? (
              <Alert variant="danger">
                <div className="min-w-0 flex-1">{formError}</div>
              </Alert>
            ) : null}

            {modal === 'create' ? (
              <>
                <div className="flex flex-col gap-1">
                  <Label>
                    {t('storage.field.bucketName')}
                    <span className="text-[var(--kg-danger)]"> *</span>
                  </Label>
                  <Select
                    value={formBucketId}
                    onValueChange={(value) => {
                      setFormBucketId(value)
                      setFormParentPath('')
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {buckets.map((bucket) => (
                        <SelectItem key={bucket.id} value={bucket.id}>
                          {bucket.displayName || bucket.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('storage.folders.parent')}</Label>
                  <Select
                    value={formParentPath || '__root__'}
                    onValueChange={(value) =>
                      setFormParentPath(value === '__root__' ? '' : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__root__">{t('storage.folders.root')}</SelectItem>
                      {parentOptions.map((folder) => (
                        <SelectItem key={folder.id} value={folder.path}>
                          {folder.path}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : selectedFolder ? (
              <div className="flex flex-col gap-1">
                <Label>{t('storage.field.path')}</Label>
                <p className="font-mono text-xs text-[var(--kg-text-muted)]">
                  {selectedFolder.bucketName || selectedBucket?.name || ''}/{selectedFolder.path}
                </p>
              </div>
            ) : null}

            <div className="flex flex-col gap-1">
              <Label htmlFor="storage-folder-name">
                {t('storage.field.name')}
                <span className="text-[var(--kg-danger)]"> *</span>
              </Label>
              <Input
                id="storage-folder-name"
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
                placeholder={t('storage.folders.name_placeholder')}
                autoFocus
              />
              {modal === 'create' ? (
                <p className="text-xs text-[var(--kg-text-muted)]">
                  {t('storage.folders.path_preview')}:{' '}
                  <span className="font-mono">
                    {formParentPath
                      ? `${formParentPath}/${formName.trim() || '…'}`
                      : formName.trim() || '…'}
                  </span>
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="storage-folder-description">
                {t('storage.field.description')}
              </Label>
              <Textarea
                id="storage-folder-description"
                rows={3}
                value={formDescription}
                onChange={(event) => setFormDescription(event.target.value)}
              />
            </div>

            <FormActions>
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => setModal(null)}
              >
                {t('storage.folders.cancel')}
              </Button>
              <Button type="submit" disabled={saving || (!formBucketId && modal === 'create')}>
                {saving
                  ? '…'
                  : modal === 'edit'
                    ? t('storage.folders.save')
                    : t('storage.folders.create')}
              </Button>
            </FormActions>
          </form>
        </DialogContent>
      </Dialog>

      <KAppStatus />
    </>
  )
}
