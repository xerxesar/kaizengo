/** Domain conflicts, revisions, and data-migrate calls used by an app's page. */

export type DomainConflict = {
  path: string
  ancestor?: string | null
  ours: string
  theirs: string
}

export type DomainRevision = {
  revision: number
  source: string
  changes: string[]
  createdAt: string
}

export type MigrateHint = {
  path: string
  hint: string
  stub: string
}

export type ApplyResult = {
  dryRun: boolean
  changes: string[]
  migrateRequired: boolean
  proposedSpec?: string | null
  migrateHints: MigrateHint[]
  domain: { app: string; revision: number; rebaseStatus?: string | null; conflictCount?: number | null }
}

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

export function fetchRevisions(app: string) {
  return gql<{ platformDomainRevisions: DomainRevision[] }>(
    `query($app:String!){ platformDomainRevisions(app:$app){ revision source changes createdAt } }`,
    { app },
  )
}

export function fetchConflicts(app: string) {
  return gql<{ platformDomainConflicts: DomainConflict[] }>(
    `query($app:String!){ platformDomainConflicts(app:$app){ path ancestor ours theirs } }`,
    { app },
  )
}

export function fetchMigratePending(app: string) {
  return gql<{
    platformDomainMigratePending: {
      app: string
      proposedSpec: string
      migrateHints: MigrateHint[]
    } | null
  }>(
    `query($app:String!){ platformDomainMigratePending(app:$app){ app proposedSpec migrateHints { path hint stub } } }`,
    { app },
  )
}

export function domainDiff(spec: string) {
  return gql<{ platformDomainDiff: { app: string; changes: string[]; migrateHints: MigrateHint[] } }>(
    `query($s:String!){ platformDomainDiff(spec:$s){ app changes migrateHints { path hint stub } } }`,
    { s: spec },
  )
}

export function applyDomain(
  spec: string,
  opts: { dryRun?: boolean; force?: boolean; migratePre?: string; migratePost?: string; noMigrate?: boolean },
) {
  return gql<{ platformApplyDomain: ApplyResult }>(
    `mutation($s:String!,$d:Boolean,$f:Boolean,$pre:String,$post:String,$n:Boolean){
      platformApplyDomain(spec:$s, dryRun:$d, force:$f, migratePre:$pre, migratePost:$post, noMigrate:$n) {
        dryRun changes migrateRequired proposedSpec migrateHints { path hint stub }
        domain { app revision rebaseStatus conflictCount }
      }
    }`,
    {
      s: spec,
      d: opts.dryRun ?? false,
      f: opts.force ?? false,
      pre: opts.migratePre ?? null,
      post: opts.migratePost ?? null,
      n: opts.noMigrate ?? false,
    },
  )
}

export type GuidedAction = 'rename' | 'backfill' | 'skip' | 'custom'

export function suggestGuided(hint: MigrateHint): GuidedAction {
  const stub = hint.stub.toLowerCase()
  if (stub.includes('rename column')) return 'rename'
  if (hint.hint.includes('new column') || stub.includes('update ')) return 'backfill'
  if (hint.hint.includes('removed')) return 'skip'
  return 'custom'
}

export function sqlForGuided(
  hint: MigrateHint,
  action: GuidedAction,
  customSQL: string,
): { phase: 'pre' | 'post' | 'none'; sql: string } {
  if (action === 'skip') return { phase: 'none', sql: '' }
  if (action === 'custom') return { phase: 'post', sql: customSQL.trim() || hint.stub.replace(/^--\s*/gm, '').trim() }
  if (action === 'rename') {
    const match = hint.stub.match(/ALTER TABLE\s+\S+\s+RENAME COLUMN\s+\S+\s+TO\s+\S+;?/i)
    return { phase: 'pre', sql: match?.[0] ?? customSQL.trim() }
  }
  const lines = hint.stub
    .split('\n')
    .map((line) => line.replace(/^\s*--\s?/, '').trim())
    .filter((line) => line && !line.startsWith('--'))
  const sql = customSQL.trim() || lines.find((line) => /^UPDATE\b/i.test(line)) || lines.join('\n')
  return { phase: 'post', sql }
}
