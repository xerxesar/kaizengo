# Environment reference

Canonical list of environment variables used by the server, CLIs, apps, and generated website projects. Set local development defaults in `.env` (loaded by `make dev` / `make run`); production bundles source `.env` through `run.sh`.

## Core server

| Variable | Default | Purpose |
|---|---|---|
| `ADDR` | `:8080` | HTTP listen address |
| `KaizenGo_APPS` | unset | Comma-separated app list to load. Unset/empty = installed + `autoInstall`; `*` is not “all compiled” |
| `KaizenGo_POSTGRES_DSN` | unset | PostgreSQL connection DSN; also seeds the initial database name in the catalog when missing |
| `KaizenGo_DATABASES_CONFIG` | `.kaizengo/databases.json` | Path to the database catalog JSON (names, selection, master password hash) |
| `NEW_PASSWORD` | unset | Plaintext master password for the database manager; hashed once on restart then cleared |
| `KaizenGo_PLUGINS` | unset | Comma-separated external gRPC plugin binaries launched at boot |
| `KaizenGo_<APP>_SCHEMA` | app name | Per-app Postgres schema override (e.g. `KaizenGo_IDENTITY_SCHEMA`, `KaizenGo_AUTH_SCHEMA`, `KaizenGo_PERMISSIONS_SCHEMA`) |
| `KaizenGo_DEV` | unset | Internal dev mode flag set by `kaizengo dev`; enables the Vite proxy/dev reload helpers |
| `KaizenGo_DEV_AUTO_RELOAD` | unset | Refresh the active view when the API restarts on its own (`make dev DEV_AUTO_RELOAD=1`) |
| `KaizenGo_DEV_SPEC_AUTO_RELOAD` | `1` | Watch YAML saves and reload spec/API (`make dev SPEC_AUTO_RELOAD=0` disables) |
| `KaizenGo_APPS_MENU_CONFIG` | `.kaizengo/apps-menu.json` | Persisted Apps menu layout, category order, and hidden apps written by Settings → Apps menu |
| `KaizenGo_PLATFORM_BUILD_TIMEOUT` | `2m` | Maximum time to build one database platform (schema setup, migrations, app wiring); a disconnected request does not cancel the shared build |

### PostgreSQL connection pool

Each loaded application database gets one bounded pool. The limit is per database: size `max_connections` above `loaded databases × pool max + admin/maintenance connections` (for example, 10 databases at the default 8 need about 85 slots). Pool parameters in `KaizenGo_POSTGRES_DSN` are honored when the matching environment variable is unset; environment variables override the DSN.

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_POSTGRES_POOL_MAX_CONNS` | `8` | Maximum connections per application database pool (not CPU-count based) |
| `KaizenGo_POSTGRES_POOL_MIN_CONNS` | `0` | Minimum idle connections kept per pool (must not exceed the maximum) |
| `KaizenGo_POSTGRES_POOL_MAX_CONN_LIFETIME` | `1h` | Maximum age of a pooled connection |
| `KaizenGo_POSTGRES_POOL_MAX_CONN_IDLE_TIME` | `30m` | Maximum time an unused connection stays open before the pool closes it |
| `KaizenGo_POSTGRES_POOL_HEALTH_CHECK_PERIOD` | `1m` | Background pool health-check interval |
| `KaizenGo_POSTGRES_CONNECT_TIMEOUT` | `5s` | Per-connection TCP/TLS connect timeout |
| `KaizenGo_POSTGRES_APPLICATION_NAME` | `kaizengo` | `application_name` reported in `pg_stat_activity` |
| `KaizenGo_POSTGRES_STATEMENT_TIMEOUT` | unset (`0`) | Optional `statement_timeout` applied to pooled sessions; Go duration, `0s` disables |
| `KaizenGo_POSTGRES_IDLE_TX_TIMEOUT` | unset (`0`) | Optional `idle_in_transaction_session_timeout`; Go duration, `0s` disables |

Database manager admin calls and SQL backup/restore use the same pool configuration capped at 1–2 connections, so they cannot claim a full application pool's budget. Local `docker-compose.yml` raises `max_connections` to 200 by default; override with `POSTGRES_MAX_CONNECTIONS`.

## Auth, identity, and permissions

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_ADMIN_EMAIL` | `admin@kaizengo.local` | Seed admin email for identity/auth/permissions/forms/website seeds |
| `KaizenGo_ADMIN_PASSWORD` | `changeme` | Seed admin password. The server logs a warning when the default is used |
| `KaizenGo_IDENTITY_SCHEMA` | `identity` | Identity app schema |
| `KaizenGo_AUTH_SCHEMA` | `auth` | Auth app schema |
| `KaizenGo_PERMISSIONS_SCHEMA` | `permissions` | Permissions app schema |

## AI assistant

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_AI_CONFIG` | `.kaizengo/ai.json` | Persisted AI settings file (mode `0600`) written by Settings → AI assistant |
| `KaizenGo_AI_PROVIDER` | `openai` (or inferred from base URL) | `openai`, `openrouter`, `opencode-go`, or `custom` |
| `KaizenGo_AI_MODEL` | provider default (`gpt-4o-mini` OpenAI, `openai/gpt-4o-mini` OpenRouter, `deepseek-v4.1-flash` OpenCode Go) | Model id |
| `KaizenGo_AI_API_KEY` | unset | Provider API key (required for OpenAI/OpenRouter; optional for a custom URL) |
| `KaizenGo_AI_BASE_URL` | provider default | Override the OpenAI-compatible base URL |
| `KaizenGo_AI_MAX_STEPS` | `8` | Max model/tool iterations per request (capped at 20) |
| `KaizenGo_AI_REFERER` | unset | OpenRouter `HTTP-Referer` header |
| `KaizenGo_AI_RATE_LIMIT_PER_MIN` | `30` | Per-user `/api/ai/chat` token-bucket rate limit; `0` disables |
| `KaizenGo_AI_MAX_CONCURRENCY` | `8` | Max concurrent `/api/ai/chat` requests; `0` disables |
| `KaizenGo_AI_MAX_BODY_MB` | `32` | Max `/api/ai/chat` request body size in MiB |
| `KaizenGo_AI_MAX_MESSAGES` | `200` | Max message history entries per `/api/ai/chat` request |
| `KaizenGo_AI_CONTEXT_TOKENS` | `48000` | Approximate prompt token budget for history compaction and old-image omission (overridden by Settings → AI assistant when stored) |
| `KaizenGo_AI_STREAM_IDLE_SECONDS` | `90` | Maximum provider stream silence before the request is aborted |
| `KaizenGo_AI_TOOL_TIMEOUT_SECONDS` | `120` | Maximum runtime for one assistant tool call (including an atomic `batch`); the tool context is cancelled and the active transaction rolls back on timeout |
| `KaizenGo_AI_LOG_FILE` | `agent.log` | Detailed JSONL assistant log file (full requests/prompts, model calls/responses, tool input/output, approvals, usage; file mode `0600`; may contain sensitive data). Set `off`/`none` to disable |

Legacy/provider-specific fallbacks are also accepted when the corresponding `KaizenGo_AI_*` value is empty: `OPENAI_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENROUTER_MODEL`, `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`, `OPENCODE_MODEL`, `OPENCODE_GO_BASE_URL`, `OPENCODE_GO_MODEL`. See [AI assistant](../apps/ai.md).

## Search

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_TYPESENSE_URL` | unset | Enable the Typesense search backend; requires the `typesense` addon |
| `KaizenGo_TYPESENSE_API_KEY` | unset | Typesense API key |
| `KaizenGo_SEARCH_CONFIG` | `.kaizengo/search.json` | Persisted model-index overrides written by the Search settings UI |
| `KaizenGo_TYPESENSE_VECTOR_DIM` | unset | Optional embedding dimension for Typesense vector fields (`float[]`); unset disables vector indexing |

## Storage

| Variable | Default | Purpose |
|---|---|---|
| `KaizenGo_S3_CONFIG` | `.kaizengo/storage.json` | Persisted storage settings file (mode `0600`) written by Settings → Storage; stored values override the `KaizenGo_S3_*` environment fallback |
| `KaizenGo_S3_ENDPOINT` | unset | S3 API endpoint (for example `http://localhost:8333` for SeaweedFS); unset disables the backend unless configured in Settings → Storage |
| `KaizenGo_S3_REGION` | `us-east-1` | SigV4 signing region |
| `KaizenGo_S3_BUCKET` | `kaizengo` | Bucket name; created on first use if missing |
| `KaizenGo_S3_ACCESS_KEY` | unset | S3 access key (required with the secret key) |
| `KaizenGo_S3_SECRET_KEY` | unset | S3 secret key (required with the access key) |
| `KaizenGo_S3_PREFIX` | empty | Optional key prefix inside the bucket |
| `KaizenGo_S3_MAX_UPLOAD_MB` | `100` | Maximum upload size in MiB |

Configure the backend in **Settings → Storage** or with these environment variables (stored settings win). See [Storage app](../apps/storage.md). The local `docker-compose.yml` SeaweedFS service uses `kaizengo` / `kaizengo-secret` and bucket `kaizengo` (`make storage-up`).

## Website backend

| Variable | Default | Purpose |
|---|---|---|
| `WEBSITE_DIST_DIR` | `.kaizengo/website/dist/<org>/<site>/` | Root directory for uploaded website dists served under `/s/<siteSlug>/` |

See [Website app](../apps/website.md) and [Website hosting](../operations/website-hosting.md).

## Frontend and Next.js

| Variable | Default | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SITE_SLUG` | `kaizengo` | Website slug; default Next base path `/s/<slug>` |
| `NEXT_PUBLIC_SITE_ROOT` | unset | `1`/`true` builds/runs at domain root (no `/s/<slug>` base or root redirect). Root builds are portable: the platform serves them under `/s/<slug>/` preview too |
| `NEXT_PUBLIC_BASE_PATH` | derived | Set by Next config (`/s/<slug>` or `/`); consumed by `siteBasePath()`, which prefers the platform-injected `window.__KG_BASE_PATH__` when present |
| `NEXT_PUBLIC_KAIZENGO_API_URL` | current origin | Browser-visible KaizenGo API origin override |
| `NEXT_PUBLIC_KAIZENGO_PLATFORM_URL` | same as API | Optional separate origin for auth/staff GraphQL |
| `KAIZENGO_API_URL` / `KAIZENGO_DEV_API_URL` | `http://localhost:8080` | Server-side / Next dev proxy backend target |
| `NEXT_OUTPUT=standalone` | unset | Next standalone server mode instead of static export (enables production rewrite/redirect proxy) |
| `NEXT_PUBLIC_SITE_URL` | `https://kaizengo.pitechno.ir` | Canonical origin for KaizenGo site metadata, sitemap and robots (dev defaults to `http://localhost:3000`) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | unset | Optional GA4 measurement ID loaded after hydration by the site's `Analytics` component |

## CLI

| Variable | Default | Purpose |
|---|---|---|
| `KAIZEN_URL` | `http://localhost:8080` | Native `kaizen` server base URL (`--url` overrides) |
| `KAIZEN_DB` | remembered from login | Database selected on login (`--db` overrides) |
| `KAIZEN_EMAIL` / `KAIZEN_PASSWORD` | unset | Non-interactive `kaizen login` credentials |

See [CLI](../guides/cli.md).

## Related

- [Installation](../getting-started/installation.md)
- [Run the platform](../getting-started/run-the-platform.md)
- [Development workflow](../getting-started/dev-workflow.md)
- [Operations: release bundle](../operations/release.md) · [Databases](../operations/databases.md)
