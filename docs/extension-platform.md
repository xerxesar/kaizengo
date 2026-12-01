# Extension platform plan

**Status:** living roadmap. **Shipped today:** capability validation (`provides` / `uses`), global extension registry + `app.yaml` `extends`, view/menu `exports` for addons (`apps/typesense` injects `platform.SearchBar`), audit/typesense addon apps, external Go apps over gRPC ([grpc-plugins.md](grpc-plugins.md)). **Still open:** packaged cross-app React widgets (e.g. `UserPicker`) and a dedicated platform search GraphQL field beyond list `KSearch`.

The UI is one React shell: `apps/core/spa` (`@/k`, `@/lib`, `@/components/ui`). Product and addon views compile into that bundle — see [React SPA](internals/react-spa.md).

**Goal:** Odoo-like composability (install an addon → behavior changes across apps) **without** Odoo-style `_inherit` (no app patches another app’s code or generated artifacts).

**Strategy:** Apps **publish capabilities**. Addons **register on extension points**. The **SDK** ships reusable components and clients. The **platform** owns cross-cutting drivers (search, audit, …).

---

## Problem statement

| Today | Limit |
|-------|-------|
| `app.yaml` + `internal/runtime/engine` | Spec-first CRUD within one app |
| Per-app `Hooks` in `module.go` | Only the owning app can register |
| `host.Provide` / `Lookup` | Ad hoc Go coupling |
| GraphQL flat schema | Public API, but no formal `uses` / `provides` |
| Shared React widgets | Live in the core shell (`@/k`, `@/components/shell`); no separate npm SDK package yet |
| Custom views → `users(orgId)` | Works via GraphQL + `@/lib`; reusable pickers not extracted yet |

We cannot install `typesense` and have every list view upgrade automatically. We cannot extend `hellospec.greeting.beforeCreate` from a separate addon module.

---

## Design principles

1. **Contracts over internals** — publish GraphQL fields (browser and CLI), gRPC services for external Go apps ([gRPC plugins](grpc-plugins.md)), UI components, lifecycle point names; never export `service/store` packages to other apps.
2. **Composition over inheritance** — ordered hook chains and slot injection, not class/view xpath patching.
3. **Platform for horizontal concerns** — search, audit, notifications, metrics → `internal/platform/*` drivers + blank-import.
4. **Declare intent in yaml** — `provides`, `uses`, `search`, `extensionPoints` for validation and docs.
5. **Fail at startup** — missing `uses` dependency or unknown extension point → clear error during `Setup`.
6. **Escape hatch preserved** — custom apps (Notes) opt into extension points manually; no forced engine.

---

## Architecture

```text
┌─────────────────────────────────────────────────────────────┐
│  Addon apps (typesense, audit, …)                           │
│  extension.Register(point, priority, handler)               │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│  sdk/extension — global registry, wildcard match, ordering  │
└──────────────────────────┬──────────────────────────────────┘
                           │
        ┌──────────────────┼──────────────────┐
        ▼                  ▼                  ▼
  sdk/engine          plugins/notes      apps/identity
  emits points        gRPC domains       provides capabilities
        │                  │                  │
        └──────────────────┴──────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│  apps/core/spa — ViewHost, registry, K*, exports.components   │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│  internal/platform — search driver, time, i18n, …             │
└─────────────────────────────────────────────────────────────┘
```

---

## Core concepts

### Capabilities (`provides` / `uses`)

Stable named surfaces other modules may depend on.

```yaml
# apps/identity/app.yaml
provides:
  - identity.users
  - identity.organizations
  - identity.memberships

# apps/auth/app.yaml
provides:
  - auth.sessions

# apps/notes/app.yaml
uses:
  - identity.users
  - permissions.rbac
```

Startup validates: every `uses` entry is satisfied by a loaded app’s `provides` (or platform built-in).

**Built-in platform capabilities** (no app required): `platform.i18n`, `platform.time`, `platform.config`.

### Extension points

Named lifecycle slots with **ordered, multi-handler** chains.

Naming convention:

```text
model.<app>.<model>.beforeCreate
model.<app>.<model>.afterCreate
model.*.afterCreate                    # wildcard — all models
graphql.<fieldName>.beforeResolve      # future
view.<app>.<view>.slot.<name>          # future UI
platform.search.query                  # driver slot
```

Handlers receive a context struct (same shape as today’s `engine.HookContext`, extended with `Point`, `Priority`).

### Shared UI (today vs plan)

| Need | Today | Planned |
|------|-------|---------|
| List/search chrome | `KSearch`, `SearchBar` (`apps/typesense` exports into list toolbars) | Backend-aware `SearchInput` for global GraphQL `search` |
| Identity pickers | Call GraphQL from your `views/*.page.tsx` via `@/lib` | Extract `UserPicker` / `OrgUnitTree` under `apps/core/spa` or a small shared package |
| Cross-app injection | `exports.components` + `exports.views` in addon `app.yaml` | Component catalog GraphQL for discovery |

Apps import platform code from `@/k` and `@/lib`, not from a removed `packages/sdk-solid` tree.

---

## Implementation phases

### Phase 0 — Document & align (1–2 days)

**Deliverables**

- [ ] This plan reviewed and linked from [internals/go-sdk.md](internals/go-sdk.md) and [development/platform.md](development/platform.md)
- [ ] Glossary in [apps.md](apps.md): *capability*, *extension point*, *addon*, *provider*
- [ ] Inventory of existing cross-app calls (plugins/notes→users, typesense→engine hooks, etc.)

**Exit criteria:** team agrees on naming conventions and non-goals (no xpath view inherit).

---

### Phase 1 — Contracts in app.yaml (3–5 days)

**Deliverables**

- [ ] `internal/domain/appspec`: `Provides []string`, `Uses []string` on `AppSpec`
- [ ] Parse + validate in `appspec.Validate()`:
  - duplicate provides
  - unknown uses at `module.Load` time (registry pass after all manifests known)
- [ ] Add `provides` / `uses` to existing `app.yaml` files:
  - `identity` → provides users, orgs, auth
  - `permissions` → provides rbac
  - `hellospec`, `typesense`, `audit` → uses / provides as needed
- [ ] `host` helper: `ValidateCapabilities(loaded []Manifest)` or run in `module.Load` after resolve

**Exit criteria:** server refuses to start if `notes` declares `uses: [identity.users]` but identity not loaded.

---

### Phase 2 — Global extension registry (5–8 days)

**Deliverables**

- [ ] New package `internal/runtime/extension`:
  ```go
  func Register(point string, priority int, fn func(ext.Context) error)
  func Run(point string, hc ext.Context) error  // sorted by priority, short-circuit on error
  func Match(point string) []Handler            // exact + wildcard patterns
  ```
- [ ] `ext.Context` embeds / mirrors `engine.HookContext` + `Point`, `App`, `Model`
- [ ] Wire `sdk/engine/model.go` pipeline:
  ```text
  normalize → app hooks → extension.Run(beforeCreate) → validate → append → project → app hooks → extension.Run(afterCreate)
  ```
- [ ] Keep existing per-app `engine.Hooks` (app-local) — run **before** global extensions or document order
- [ ] Proof addon: `apps/audit` (or test module) registers `model.*.afterCreate` → structured log
- [ ] Document extension point catalog in [internals/go-sdk.md](internals/go-sdk.md)

**Exit criteria:** audit addon logs greeting create/delete without editing `hellospec/hooks.go`.

---

### Phase 3 — Identity client + components (4–6 days)

**Deliverables**

- [ ] Shared `fetchUsers` / `fetchUser` helpers next to `@/lib` (or a thin `packages/` module)
- [ ] `UserPicker.tsx`, `UserTable.tsx` (minimal) in the core shell
- [ ] Example consumer in a tutorial or `plugins/notes` view
- [x] GraphQL documented under [auth.md](auth.md) / [capabilities.md](capabilities.md)
- [x] `identity` app.yaml lists `provides: [identity.users, …]`

**Exit criteria:** new engine app can add assignee field with `<UserPicker />` and zero custom GraphQL.

---

### Phase 4 — Platform search + extension-ready lists (8–12 days)

**Deliverables**

- [ ] `internal/platform/search`:
  - `Backend` interface: `Query`, `Upsert`, `Delete`
  - Noop default (client-side filter fallback)
- [ ] `internal/domain/appspec`: optional `search.collections[]` on models
- [ ] Engine: `AfterCreate`/`AfterUpdate`/`AfterDelete` → `search.Upsert/Delete` when collection declared
- [ ] GraphQL: `search(q: String!, collections: [String!]): [SearchHit!]!`
- [ ] Global `SearchInput` — debounced query → GraphQL `search` → `onResults` callback (list views already use `KSearch` + `platform.search.query`)
- [x] `apps/typesense` addon registers `platform.search.backend` and list toolbar exports

**Exit criteria:** with noop backend, behavior unchanged; with typesense driver, Notes search hits remote index without Notes code changes.

---

### Phase 5 — Extension declarations in yaml (optional, 5–7 days)

**Deliverables**

- [ ] `app.yaml` syntax for addon extensions:
  ```yaml
  extends:
    - point: model.*.afterCreate
      handler: indexDocument   # resolved via RegisterHook name catalog
  ```
- [ ] `extension.RegisterNamed("indexDocument", fn)` + engine resolves at Setup
- [ ] CLI template for addon app scaffold

**Exit criteria:** typesense addon wires handlers from yaml + small Go register file.

---

### Phase 6 — View slots & component catalog (future, 2–3 weeks)

**Deliverables**

- [ ] `{app}Components` GraphQL or static manifest from `exports.components` in yaml
- [ ] Engine-generated list views accept `toolbar` slot
- [ ] Spec:
  ```yaml
  extends:
    views:
      - match: "*.list"
        slot: toolbar
        component: platform.SearchBar
  ```
- [x] SPA shell reads slot manifest from `exports.views` and mounts exported components

**Exit criteria:** typesense addon injects search bar into hellospec list without editing hellospec SPA. **Met today** via `apps/typesense/app.yaml` `exports.views`.

---

## Non-goals (explicit)

- Odoo `_inherit` on models or views
- Runtime patching of Go types or React view trees
- Cross-app direct database joins
- Automatic GraphQL schema merging / federation per app
- Extension handlers in interpreted scripts (WASM/JS) — Go only for v1

---

## Migration path for existing apps

| App | Phase 1 | Phase 2 | Phase 3 | Phase 4 |
|-----|---------|---------|---------|---------|
| hellospec | target app | `exports.views` search bar | — | `search:` yaml |
| typesense | addon | wildcard model hooks | SearchBar export | driver env |
| audit | addon | mutation logging hooks | — | — |
| identity | provides users/orgs | — | shared pickers (planned) | — |
| plugins/notes | external domain | gRPC hooks | custom views in plugin | search index |

---

## Risks & mitigations

| Risk | Mitigation |
|------|------------|
| Hook order bugs | Priority int + documented default; dev mode logs chain |
| Wildcard too broad | Require explicit `optIn: extensions` on app.yaml for `model.*` |
| Performance (many handlers) | Benchmark; allow skip if noop backend |
| Circular extensions | Extensions may not call mutations that re-enter same point without guard |
| SDK drift from GraphQL | CI check: SDK client queries match identity gql schema |

---

## Success metrics

1. **Audit addon** logs all engine model mutations with zero per-app code.
2. **Notes plugin** uses GraphQL `users` / generated types — no duplicated identity store.
3. **Typesense addon** indexes models via wildcard hooks + yaml `search:` — no edits to product apps’ `hooks.go`.
4. **New app** `uses: [identity.users]` fails fast if identity not in `KaizenGo_APPS`.
5. Docs: a third-party developer can build an addon from [internals/go-sdk.md](internals/go-sdk.md) + this plan alone.

---

## Recommended first sprint (2 weeks)

Week 1: **Phase 1 + Phase 2** (capabilities validation + global extension registry + audit proof).

Week 2: **Phase 3** (shared identity pickers + plugin/notes example).

Defer Phase 4 (search platform) until extension registry is proven — search is the first real addon consumer of wildcards.

---

## Out-of-process extensions

In-tree apps keep `host.Provide` / `Lookup` and GraphQL. When Go code must run as a **separate binary**, it is an external app served over **gRPC via [hashicorp/go-plugin](https://github.com/hashicorp/go-plugin)**. Its hooks are bound as ordinary extension handlers on the same points (`model.<app>.<model>.<phase>`, wildcards allowed), so ordering and before/after semantics are identical to in-process handlers. GraphQL stays north–south (SPA and CLI).

Details: [grpc-plugins.md](grpc-plugins.md).

---

## Open questions

1. **Hook order:** app-local hooks vs global extensions — local first or global first?
2. **After* errors:** ignore (today) vs collect vs fail — align for extensions?
3. **Capability versioning:** `identity.users/v2` when GraphQL or protobuf breaking change?
4. **Opt-in vs opt-out** for wildcard extensions on sensitive apps (identity, permissions)?

Track decisions in this doc as ADR-style bullets when resolved. Platform-level decisions live in [Architecture → Decisions](architecture.md#decisions).
