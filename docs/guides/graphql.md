# GraphQL

## Design

GraphQL is a **runtime registry** on `host.GQL`. Apps register fields in `Setup`. The platform mounts a single `/graphql` handler (`internal/runtime/shell`) after every app has set up — the server does not import app packages for routing.

This is the **north–south** API (React SPA, in-web CLI, native CLI). Cross-app calls inside the process use `host.Provide` / `Lookup`. Out-of-process Go apps use gRPC via go-plugin; see [grpc-plugins.md](grpc-plugins.md). Keep GraphQL as the client API.

**CQRS apps** (`queries:` / `commands:` in `app.yaml`) expose only named fields (e.g. `hellospecGreetings`, `hellospecPostGreeting`). Generic `createX` / `listX` model CRUD is omitted. See [Go SDK → CQRS](go-sdk.md).

```go
// in your app Setup
host.GQL.RegisterQuery("myField", &graphql.Field{
	Type: graphql.NewNonNull(graphql.String),
	Resolve: func(graphql.ResolveParams) (any, error) {
		return "hi", nil
	},
})

host.GQL.RegisterMutation("doThing", &graphql.Field{ … })
```

Library: [`graphql-go/graphql`](https://github.com/graphql-go/graphql) + handler (GraphiQL on the same endpoint).

## Auth

`/graphql` is behind `auth.RequireAuth`. Unauthenticated requests get **401**. Browser and SPA clients must send the session cookie (`credentials: 'include'`) or `Authorization: Bearer <sessionID>`. See [auth.md](auth.md).

Some fields also enforce **permissions** (e.g. identity mutations). Failures surface as GraphQL errors / forbidden from the resolver.

## Endpoint

- `POST /graphql` — queries and mutations  
- Browser GraphiQL UI is enabled on `/graphql` (GET) — sign in first (cookie), or pass a Bearer session

Example (after login):

```bash
curl -c cookies.txt -s http://localhost:8080/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@kaizengo.local","password":"changeme"}'

curl -b cookies.txt -s http://localhost:8080/graphql \
  -H 'content-type: application/json' \
  -d '{"query":"{ hellospecPing }"}'
```

### Built-in fields (when apps are loaded)

**Platform** (i18n and search drivers; shell meta when loaded)

```graphql
query { i18n(prefix: "shell.") { locale dir entries { key value } } }
query { search(q: "hello") { id title snippet } }
```

**Platform meta** (runtime domain definitions, catalog, CLI; see [architecture](architecture.md#graphql-platform-meta-surface))

```graphql
query { platformCatalog(app: "crm") { app kind name field args { name type required } returnFields fields { name type required values relation readonly computed } lifecycleField lifecycle { from to command system } groupableFields } }
query { platformDomains(kind: "dynamic") { app kind revision layerRevision source loaded error } }
query { platformDomain(app: "identity") { kind spec layer baseRevision layerRevision } }
query { platformDomainRevisions(app: "identity") { revision layer source changes createdAt } }
query { platformDomainDiff(spec: "…yaml…") { app changes } }
mutation { platformApplyDomain(spec: "…yaml…", dryRun: true) { changes domain { revision } } }
mutation { platformRevertDomain(app: "crm", revision: 2) { changes domain { revision } } }
mutation { platformDeleteDomain(app: "crm") { changes } }
query { platformExportDomains }
mutation { platformImportDomains(bundle: "…yaml…", dryRun: true) { changes domain { app } } }
mutation { platformShell(line: "query crm.leads") { ok output data } }
query { platformShellCommands { name usage summary } }
query { platformPlugins { name version apps hooks handlers } }
```

**Record history** (platform, automatic for every engine model)

```graphql
query { recordHistory(app: "hellospec", model: "greeting", recordId: "…") { id action actorId createdAt reason relatedApp relatedModel relatedRecordId relatedLabel changes { field from to } } }
mutation { updateRecordHistoryReason(id: "…", reason: "Corrected the greeting") { id reason reasonUpdatedAt } }
```

Every model create/update/delete appends an entry (actor, timestamp, changed fields). One level of related child record changes (e.g. purchase-request lines) is propagated to the parent's history; entries carry `relatedApp/relatedModel/relatedRecordId/relatedLabel`. Reasons are optional and editable only by that entry's actor. Disable tracking with `history: false` on a model, or on individual fields to omit their changes (and skip child propagation through a disabled relation).

**Auth** (`apps/auth`)

```graphql
query { me { id email name roles orgId } }
mutation { changePassword(currentPassword: "old", newPassword: "new-secret") }
mutation { setUserPassword(userId: "…", newPassword: "new-secret") }
```

**Identity** (`apps/identity` — CQRS public API)

```graphql
query { identityOrganizations { id name slug } }
query { identityOrgUnits { id name type parentId } }
query { identityUsers { id email name status } }
query { identityMemberships { id userId orgUnitId role } }
mutation { identityPostOrgUnit(name: "…", type: "team") { id name type } }
```

**HelloSpec** (`apps/hellospec` — CQRS public API)

```graphql
query { hellospecGreetings { id message mood } }
query { hellospecGreeting(id: "…") { id message } }
mutation { hellospecPostGreeting(message: "Hi", mood: "happy") { id message } }
mutation { hellospecReviseGreeting(id: "…", message: "Hello") { id } }
mutation { hellospecDiscardGreeting(id: "…") }
```

**Settings**

```graphql
query { settings { locale defaultCalendar shellTitle locales { id name dir } } }
mutation { updateSettings(locale: "fa", defaultCalendar: "persian", shellTitle: "KaizenGo") { locale } }
query { appsMenu { layout columns categoryOrder hiddenApps } }
mutation {
  updateAppsMenu(
    layout: "sections",
    columns: 3,
    categoryOrder: ["Workspace", "Operations"],
    hiddenApps: ["audit"]
  ) { layout columns categoryOrder hiddenApps }
}
```

**Home** (`apps/home` — CQRS inbox screens)

```graphql
query { homeNotifications { id message status kind read createdAt } }
query { homeMails { id subject body read createdAt } }
```

**Automation** (`apps/automation` — workflows and jobs)

```graphql
query { automationRuns { id app workflow status error createdAt } }
query { automationRun(id: "…") { id status stepsSummary contextLinks canApprove } }
mutation { automationDismissRun(id: "…") { id status } }
query { automationJobRuns { id app job status error scheduledFor manual } }
query { workflowInbox { notifications { id message read } mail { id subject read } } }
mutation { workflowMarkRead(kind: "notification", id: "…") }
mutation { jobRun(app: "procure", name: "nudgePending") { id status error } }
```

**App Manager** (`apps/appman`)

```graphql
query { apps { name title version installedVersion installed status upgrade autoInstall depends conflictCount pendingMigrations rebaseStatus migratePending migrationConflicts } }
mutation { installApp(name: "typesense") { name installed version } }
mutation { upgradeApp(name: "typesense") { name version installedVersion status conflictCount pendingMigrations rebaseStatus migratePending } }
mutation { upgradeApp(name: "hellospec", resolutions: "[{\"path\":\"title\",\"side\":\"ours\"}]", force: false, acceptDrift: false) { status conflictCount } }
```

A clean upgrade stamps this database's installed label at platform start, for code already running in the process. `upgradeApp` finishes an app that is blocked. `resolutions` is a JSON list of `{path, side}` (`ours`/`tip` or `theirs`/`code`). `force` takes code on every conflict path. `acceptDrift` keeps a migration file whose checksum no longer matches the applied bytes. It does not switch binaries — [Databases and releases](architecture.md#databases-and-releases).

**Domains** (platform meta — see [CLI](cli.md) `domain` / [Architecture](architecture.md))

```graphql
query { platformDomains { app revision rebaseStatus conflictCount loaded error } }
query { platformDomainConflicts(app: "hellospec") { path ancestor ours theirs } }
mutation { platformApplyDomain(spec: "…yaml…", dryRun: true) { changes } }
mutation { platformRebaseDomain(app: "hellospec", resolutions: [{ path: "title", side: "ours" }], force: false, dryRun: false) { changes domain { revision rebaseStatus conflictCount } } }
mutation { platformSetWorkflows(app: "procure", workflows: "- name: purchaseApproval\n  …") { changes migrateRequired } }
mutation { platformSetJobs(app: "procure", jobs: "- name: nudgePending\n  …") { changes migrateRequired } }
mutation { jobRun(app: "procure", name: "nudgePending") { id status error } }
```

External **notes**-style apps ship as [gRPC plugins](grpc-plugins.md) (`plugins/notes`); their GraphQL fields appear after the plugin applies its domain.

## Client usage (SPA)

`make generate` (`kaizengo gen-types`) writes a TypeScript record next to each Go model type: `apps/<app>/__types__/<model>.ts`. Views import that type. It follows the GraphQL JSON shape of the record (string dates, nullable optional fields). List and form screens still load data through `useKQuery` / `K*`; the generated file is the type, not a second client.

Always include credentials:

```ts
const res = await fetch('/graphql', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: '{ hellospecGreetings { id message } }' }),
})
const { data, errors } = await res.json()
```

In Vite spa-dev, `/graphql` and `/auth` are proxied to `:8080`.

`@/lib` helpers (`syncDocumentLocale`, and `fetch` wrappers in app `lib/graphql.ts`) already send credentials. SPA UI strings use compiled `.po` catalogs; the GraphQL `i18n` field is optional for catalog access.

## Server state

Keep mutable state in your app package, `Provide` it on the host if other apps need it, and close over it in GraphQL resolvers (see `apps/auth`).

## Without an app

```bash
KaizenGo_APPS=home,identity ./bin/server
# { hellospecGreetings } → Cannot query field "hellospecGreetings"
```

## Related

- [grpc-plugins.md](grpc-plugins.md) — external Go apps (go-plugin + gRPC)
- [capabilities.md](capabilities.md) — `provides` / `uses`
- [extension-platform.md](../roadmap/extension-platform.md) — hooks and composition
