export type StorageVisibility = 'private' | 'public'

export type StorageUploadOptions = {
  app?: string
  visibility?: StorageVisibility
  ownerApp?: string
  ownerModel?: string
  ownerRecordId?: string
  metadata?: Record<string, unknown>
  name?: string
}

export type StorageFile = {
  id: string
  orgId: string
  authorId: string
  app: string
  key: string
  bucket: string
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

/** Delete a file through the central storage app GraphQL command. */
export async function deleteStorageFile(id: string): Promise<void> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'mutation ($id: ID!) { storageDeleteFile(id: $id) }',
      variables: { id },
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || Array.isArray(json.errors) && json.errors.length > 0) {
    const message =
      json.errors?.[0]?.message ??
      (typeof json.error === 'string' ? json.error : `delete failed (${res.status})`)
    throw new Error(message)
  }
}
