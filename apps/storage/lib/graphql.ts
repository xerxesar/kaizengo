export type StorageSettings = {
  endpoint: string
  region: string
  bucket: string
  keyPrefix: string
  maxUploadMb: number
  hasAccessKey: boolean
  accessKeyHint: string
  hasSecretKey: boolean
  secretKeyHint: string
  configured: boolean
  missingReason: string
}

export type StorageSettingsInput = {
  endpoint: string
  region: string
  bucket: string
  keyPrefix: string
  maxUploadMb: number
  accessKey?: string
  secretKey?: string
  clearAccessKey?: boolean
  clearSecretKey?: boolean
}

export type StorageTestResult = {
  ok: boolean
  bucketExists: boolean
  error: string
}

const storageSettingsFields = `
  endpoint region bucket keyPrefix maxUploadMb
  hasAccessKey accessKeyHint hasSecretKey secretKeyHint configured missingReason
`

const storageSettingsMutationArgs = `
  $endpoint: String, $region: String, $bucket: String, $keyPrefix: String,
  $maxUploadMb: Int, $accessKey: String, $secretKey: String,
  $clearAccessKey: Boolean, $clearSecretKey: Boolean
`

const storageSettingsMutationArgsPassed = `
  endpoint: $endpoint, region: $region, bucket: $bucket, keyPrefix: $keyPrefix,
  maxUploadMb: $maxUploadMb, accessKey: $accessKey, secretKey: $secretKey,
  clearAccessKey: $clearAccessKey, clearSecretKey: $clearSecretKey
`

function storageSettingsVariables(input: StorageSettingsInput) {
  return {
    endpoint: input.endpoint,
    region: input.region,
    bucket: input.bucket,
    keyPrefix: input.keyPrefix,
    maxUploadMb: input.maxUploadMb,
    accessKey: input.accessKey?.trim() || null,
    secretKey: input.secretKey?.trim() || null,
    clearAccessKey: Boolean(input.clearAccessKey),
    clearSecretKey: Boolean(input.clearSecretKey),
  }
}

export async function storageGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(body.errors.map((e: { message: string }) => e.message).join(', '))
  }
  return body.data as T
}

export function fetchStorageSettings() {
  return storageGraphQL<{ storageSettings: StorageSettings }>(
    `{ storageSettings { ${storageSettingsFields} } }`,
  )
}

export function updateStorageSettings(input: StorageSettingsInput) {
  return storageGraphQL<{ updateStorageSettings: StorageSettings }>(
    `mutation (${storageSettingsMutationArgs}) {
      updateStorageSettings(${storageSettingsMutationArgsPassed}) { ${storageSettingsFields} }
    }`,
    storageSettingsVariables(input),
  )
}

export function testStorageSettings(input: StorageSettingsInput) {
  return storageGraphQL<{ testStorageSettings: StorageTestResult }>(
    `mutation (${storageSettingsMutationArgs}) {
      testStorageSettings(${storageSettingsMutationArgsPassed}) { ok bucketExists error }
    }`,
    storageSettingsVariables(input),
  )
}
