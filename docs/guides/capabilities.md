# Capability contracts

Apps declare what they **provide** (stable surfaces other modules may use) and what they **require** (`uses`). The server validates every `uses` entry at startup against loaded `provides` plus platform built-ins.

See also [extension-platform.md](../roadmap/extension-platform.md) for how capabilities connect to extension points and SDK clients, and [grpc-plugins.md](grpc-plugins.md) for the planned out-of-process (go-plugin + gRPC) provider path.

## Declaring capabilities

In `app.yaml`:

```yaml
# apps/identity/app.yaml
provides:
  - identity.users
  - identity.organizations
  - identity.memberships
uses:
  - platform.i18n

# apps/auth/app.yaml
provides:
  - auth.sessions
uses:
  - identity.users

# apps/hellospec/app.yaml
depends:
  - home
  - identity
  - auth
  - permissions
uses:
  - identity.users
  - permissions.rbac
```

| Field | Meaning |
|-------|---------|
| `provides` | Named capability surfaces this app publishes |
| `uses` | Capabilities required at runtime (validated at startup) |
| `depends` | Load order only — does **not** imply capability satisfaction |

If an app declares `uses: [identity.users]` but `identity` is excluded from `KaizenGo_APPS`, startup fails with a clear error.

## Platform built-ins

Always available without an app provider:

| Capability | Provided by |
|------------|-------------|
| `platform.i18n` | `internal/platform/i18n` |
| `platform.time` | `internal/platform/time` |
| `platform.config` | `internal/platform/config` |
| `platform.shell` | `internal/runtime/shell` (SPA, `/graphql`, nav/keymap catalogs) |

## Current catalog

| Capability | Provider app | Contract |
|------------|--------------|----------|
| `identity.users` | `identity` | GraphQL `identityUsers`, `identityUser` |
| `identity.organizations` | `identity` | Orgs and org units |
| `identity.companies` / `identity.sites` / `identity.projects` | `identity` | Placement records used by the active-placement switcher and scoped data |
| `identity.memberships` | `identity` | User-to-org-unit memberships and roles |
| `auth.sessions` | `auth` | `/auth/login`, sessions, `me` query |
| `permissions.rbac` | `permissions` | Unified `acl_entry` RBAC (`Can` / `MustAllow` / `ListDomain`) |
| `appman.apps` | `appman` | GraphQL `apps`, `installApp`, `upgradeApp` |
| `platform.search.backend` | `typesense` | GraphQL `search`, index sync on CRUD |
| `storage.files` | `storage` | In-process `storage.Service`, GraphQL `storageConfig`/`storageSettings`/`updateStorageSettings`/`testStorageSettings`/`storageFiles`/`storageFile`/`storageUpdateFile`/`storagePresignFile`/`storageDeleteFile`, HTTP `/api/storage/*`; owned files enforce the owner record ACL, including list/count/group filtering |
| `workflow.engine` | `automation` | Durable runs, notifications, and inbox GraphQL. Steps call commands and queries |
| `jobs.engine` | `automation` | `jobs:` definitions, scheduled ticks, and `kaizengo.job_run` |
| `duties.engine` | `duties` | Reusable duty requests, kinds, triggers, escalation, and lifecycle gates |

Naming: lowercase segments separated by dots (`identity.users`). Version suffixes (e.g. `/v2`) are deferred until a breaking change.

## Platform search

GraphQL query (requires authenticated session):

```graphql
query ($q: String!, $collections: [String!]) {
  search(q: $q, collections: $collections) {
    id
    collection
    title
    snippet
    score
  }
  searchBackend
}
```

Engine apps with `search:` on a model auto-index on create/update/delete. Custom apps call `search.Upsert`/`Delete` from their service layer.

Default backend is in-memory (dev-friendly). Set `KaizenGo_TYPESENSE_URL` and load `apps/typesense` for remote indexing.

The Typesense addon:

- Registers `platform.search.query` middleware so GraphQL `search` / SearchBar hits Typesense for indexed fields (falls back to memory on error or when unset)
- Owns the search settings UI (`apps/typesense/views/SearchSettings.page.tsx`) and injects a **Search** tab into the Settings app via `exports.views` (`slot: tabs`)
- Exposes GraphQL `searchConfig`, `updateSearchModelConfig`, `reindexSearchModel`

## Identity users — GraphQL contract

Apps that `uses: [identity.users]` should consume users via the GraphQL fields below, from a React view (`@/lib`). Do not import another app's Go types.

### Query: list org members

```graphql
query ($orgId: ID!) {
  users(orgId: $orgId) {
    id
    orgId
    email
    name
    status
    createdAt
  }
}
```

Requires an authenticated session with access to the org.

### Query: single user

```graphql
query ($id: ID!) {
  user(id: $id) {
    id
    orgId
    email
    name
    status
    createdAt
    memberships { id orgUnitId role }
  }
}
```

### Calling it from a view

Send the session cookie, the same way `apps/identity/lib/graphql.ts` does. There is no separate identity widget package; build the picker from these queries and `@/components/ui`.

```ts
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
```

## Validation

After dependency resolution in `internal/host/module/load.go`:

1. Collect `provides` from every loaded app's `app.yaml`
2. Merge with `platform.*` built-ins
3. Fail if any app's `uses` is missing from the merged set

Implementation: `sdk/appspec.ValidateLoadedCapabilities`.

## Related

- [auth.md](auth.md) — sessions and identity
- [acl.md](acl.md) — unified ACL policies and enforcement
- [Go SDK](go-sdk.md) — extension points and engine hooks
- [extension-platform.md](../roadmap/extension-platform.md) — full extension platform design
- [grpc-plugins.md](grpc-plugins.md) — gRPC + go-plugin for out-of-process providers
