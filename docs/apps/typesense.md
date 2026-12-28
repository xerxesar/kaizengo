# Typesense addon

`apps/typesense` is an optional search addon (compiled in via `apps/apps.go`, but **not** `autoInstall`). Install it from App Manager or include it in `KaizenGo_APPS`. It provides `platform.search.backend`, depends on `home`, injects search UI into other apps via `exports.views` / `exports.components`, and adds a **Search** tab to Settings.

## What it registers

- **Search driver:** when `KaizenGo_TYPESENSE_URL` is set, replaces the in-memory search backend with the Typesense HTTP backend and registers `platform.search.query` query middleware. Indexed-field searches hit Typesense first and fall back to the in-memory index on error or when unset.
- **Mutation sync:** `extends` wildcard handlers on `model.*.*.afterCreate`, `afterUpdate`, and `afterDelete` (`indexDocument` / `deleteDocument`), plus the named `platform.search.query` handler (`queryDocuments`).
- **List search UI:** exports `platform.SearchBar` into `hellospec` and `identity` `*.list` toolbars.
- **Settings UI:** `SearchSettings` page (`apps/typesense/views/SearchSettings.page.tsx`) injected into the Settings app under the **Search** menu, backed by persisted model-index overrides.

## GraphQL

```graphql
query { searchConfig { backend connected models { app model collection enabled documentCount fields { name type selected } } } }
mutation { updateSearchModelConfig(app: "hellospec", model: "greeting", enabled: true, fields: ["message", "mood", "label"]) { backend models { app model enabled documentCount } } }
mutation { reindexSearchModel(app: "hellospec", model: "greeting") { indexed searchConfig { backend } } }
```

- `searchConfig` reports the active backend, whether Typesense is connected, and per-model index state.
- `updateSearchModelConfig` persists per-model enable/field selection to the search config file; enabling requires at least one field.
- `reindexSearchModel` reindexes one model (optionally ensuring a single field is indexed).

The generic search query (`search(q, collections)`) is registered by the platform search layer; see [Capabilities](../guides/capabilities.md#platform-search).

## Environment and storage

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_TYPESENSE_URL` | unset | Enable the Typesense backend; unset uses in-memory search |
| `KaizenGo_TYPESENSE_API_KEY` | unset | Typesense API key |
| `KaizenGo_SEARCH_CONFIG` | `.kaizengo/search.json` | Persisted model-index overrides written by `updateSearchModelConfig` |

Without `KaizenGo_TYPESENSE_URL`, the addon still provides its settings UI and list toolbar injection, while search runs on the in-memory backend.

## Related

- [Capabilities](../guides/capabilities.md) — `platform.search.backend` and search contract
- [Go SDK — platform search](../guides/go-sdk.md) — `search:` model config and extension points
- [Apps catalog](index.md)
