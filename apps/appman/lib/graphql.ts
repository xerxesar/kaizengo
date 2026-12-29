async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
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

export type AppRow = {
  id: string
  name: string
  title: string
  summary: string
  icon?: string | null
  color?: string | null
  categories?: string | null
  version: string
  installedVersion?: string | null
  installed: boolean
  loaded: boolean
  autoInstall: boolean
  upgrade: boolean
  status: string
  depends: string
  conflictCount: number
  pendingMigrations: number
  rebaseStatus: string
  migratePending: boolean
  conflicts: string
  migrationConflicts: string
  loadError?: string | null
}

const fields = `
  id name title summary icon color categories version installedVersion
  installed loaded autoInstall upgrade status depends
  conflictCount pendingMigrations rebaseStatus migratePending
  conflicts migrationConflicts loadError
`

export function fetchApps() {
  return gql<{ appmanApps: AppRow[] }>(`{ appmanApps { ${fields} } }`).then((d) => d.appmanApps ?? [])
}

export function installApp(name: string) {
  return gql<{ appmanInstallApp: AppRow }>(
    `mutation ($name: String!) { appmanInstallApp(name: $name) { ${fields} } }`,
    { name },
  ).then((d) => d.appmanInstallApp)
}

export type UpgradeOptions = {
  resolutions?: string
  force?: boolean
  acceptDrift?: boolean
}

export function upgradeApp(name: string, opts?: UpgradeOptions) {
  return gql<{ appmanUpgradeApp: AppRow }>(
    `mutation ($name: String!, $resolutions: String, $force: Boolean, $acceptDrift: Boolean) {
      appmanUpgradeApp(name: $name, resolutions: $resolutions, force: $force, acceptDrift: $acceptDrift) { ${fields} }
    }`,
    { name, resolutions: opts?.resolutions ?? null, force: opts?.force ?? false, acceptDrift: opts?.acceptDrift ?? false },
  ).then((d) => d.appmanUpgradeApp)
}
