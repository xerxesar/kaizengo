export type StorageVisibility = 'private' | 'public'

export type StorageUploadOptions = {
  app?: string
  bucket?: string
  folderId?: string
  visibility?: StorageVisibility
  ownerApp?: string
  ownerModel?: string
  ownerRecordId?: string
  metadata?: Record<string, unknown>
  name?: string
}

export type StorageBucket = {
  id: string
  name: string
  displayName?: string | null
  description?: string | null
  isDefault: boolean
}

export type StorageFolder = {
  id: string
  bucketId: string
  bucketName?: string | null
  name: string
  path: string
  description?: string | null
}

export type StorageFile = {
  id: string
  orgId: string
  authorId: string
  app: string
  key: string
  bucket: string
  folderId?: string | null
  folderPath?: string | null
  name: string
  mimeType: string
  size: number
  etag: string
  visibility: StorageVisibility
  metadata?: Record<string, unknown> | null
  ownerApp?: string | null
  ownerModel?: string | null
  ownerRecordId?: string | null
  url: string
  publicUrl?: string | null
  createdAt: string
  updatedAt: string
}

/** Upload a browser File through the central storage app (`POST /api/storage/files`). */
export async function uploadStorageFile(
  file: File,
  options: StorageUploadOptions = {},
): Promise<StorageFile> {
  const form = new FormData()
  form.append('file', file, options.name ?? file.name)
  if (options.app?.trim()) form.append('app', options.app.trim())
  if (options.bucket?.trim()) form.append('bucket', options.bucket.trim())
  if (options.folderId?.trim()) form.append('folderId', options.folderId.trim())
  if (options.visibility) form.append('visibility', options.visibility)
  if (options.ownerApp?.trim()) form.append('ownerApp', options.ownerApp.trim())
  if (options.ownerModel?.trim()) form.append('ownerModel', options.ownerModel.trim())
  if (options.ownerRecordId?.trim()) form.append('ownerRecordId', options.ownerRecordId.trim())
  if (options.metadata && Object.keys(options.metadata).length > 0) {
    form.append('metadata', JSON.stringify(options.metadata))
  }
  const res = await fetch('/api/storage/files', {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message =
      typeof json.error === 'string' && json.error.trim()
        ? json.error
        : `upload failed (${res.status})`
    throw new Error(message)
  }
  return json as StorageFile
}

async function storageGQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || (Array.isArray(json.errors) && json.errors.length > 0)) {
    const message =
      json.errors?.[0]?.message ??
      (typeof json.error === 'string' ? json.error : `storage request failed (${res.status})`)
    throw new Error(message)
  }
  return json.data as T
}

export async function listStorageBuckets(): Promise<StorageBucket[]> {
  const data = await storageGQL<{ storageBuckets: StorageBucket[] }>(
    `query {
      storageBuckets(orderBy: ["name:asc"]) { id name displayName description isDefault }
    }`,
  )
  return data.storageBuckets ?? []
}

export async function listStorageFolders(bucketId?: string): Promise<StorageFolder[]> {
  const data = await storageGQL<{ storageFolders: StorageFolder[] }>(
    `query {
      storageFolders(orderBy: ["path:asc"]) { id bucketId bucketName name path description }
    }`,
  )
  const folders = data.storageFolders ?? []
  return bucketId ? folders.filter((folder) => folder.bucketId === bucketId) : folders
}

/** Delete a file through the central storage app GraphQL command. */
export async function deleteStorageFile(id: string): Promise<void> {
  await storageGQL('mutation ($id: ID!) { storageDeleteFile(id: $id) }', { id })
}
