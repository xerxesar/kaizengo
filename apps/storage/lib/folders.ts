import type { StorageFolder } from '@/lib'
import { storageGraphQL } from './graphql'

const folderFields = `id bucketId bucketName name path description`

export function createStorageFolder(input: {
  bucketId: string
  name: string
  path: string
  description?: string
}) {
  return storageGraphQL<{ storageCreateFolder: StorageFolder }>(
    `mutation (
      $bucketId: ID!, $name: String!, $path: String, $description: String
    ) {
      storageCreateFolder(
        bucketId: $bucketId, name: $name, path: $path, description: $description
      ) { ${folderFields} }
    }`,
    {
      bucketId: input.bucketId,
      name: input.name,
      path: input.path,
      description: input.description?.trim() || null,
    },
  )
}

export function updateStorageFolder(input: {
  id: string
  name: string
  description?: string
}) {
  return storageGraphQL<{ storageUpdateFolder: StorageFolder }>(
    `mutation ($id: ID!, $name: String, $description: String) {
      storageUpdateFolder(id: $id, name: $name, description: $description) {
        ${folderFields}
      }
    }`,
    {
      id: input.id,
      name: input.name,
      description: input.description?.trim() || null,
    },
  )
}

export async function deleteStorageFolder(id: string) {
  await storageGraphQL<{ storageDeleteFolder: boolean }>(
    `mutation ($id: ID!) { storageDeleteFolder(id: $id) }`,
    { id },
  )
}
