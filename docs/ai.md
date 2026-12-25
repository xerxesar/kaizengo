# AI assistant

The shell includes an AI assistant docked at the bottom like the terminal panel,
with a button to open it as a full page (`/app/ai`). It uses **assistant-ui** and
the **Vercel AI SDK** on the client and a native Go endpoint on the server.

## How the pieces fit

```text
Browser (/app/ai)
  assistant-ui Thread + Composer
        │
  useChatRuntime (AssistantChatTransport, AI SDK UI Message Stream)
        │  POST /api/ai/chat  (cookie session + placement headers)
        ▼
Go host  internal/runtime/ai
  ├─ session / ACL identity in request context
  ├─ system prompt + current page context
  ├─ OpenAI-compatible Chat Completions stream
  └─ platform_shell tool ──► internal/runtime/shell (GraphQL schema, ACL)
```

### Why the backend is Go, not a Node route

The Vercel AI SDK and `@assistant-ui/ai-sdk` are TypeScript libraries. They do not
provide a Go server SDK. The integration point between the browser runtime and
any backend is the AI SDK **UI Message Stream** protocol (SSE frames with
`x-vercel-ai-ui-message-stream: v1`). `internal/runtime/ai` implements that
protocol directly in Go, so the platform stays a single Go binary with no Node
sidecar:

- `POST /api/ai/chat` accepts the AI SDK `UIMessage[]` history and streams
  `start`, `start-step`, `text-*`, `tool-*`, `finish-step`, `finish` parts back.
- The server calls an OpenAI-compatible `/chat/completions` endpoint with
  `stream: true` and forwards text deltas and tool calls. Supported providers:
  - **OpenAI** (`openai`) — default base URL `https://api.openai.com/v1`
  - **OpenRouter** (`openrouter`) — default base URL `https://openrouter.ai/api/v1`
    (sends `X-Title: KaizenGo` and optional `HTTP-Referer`)
  - **OpenCode Go** (`opencode-go`) — default base URL
    `https://opencode.ai/inference/go/openai/v1`, default model
    `deepseek-v4.1-flash`; sends the required stable `x-opencode-session` header,
    `x-opencode-client: kaizengo`, and a non-generic user agent
  - **OpenAI-compatible** (`custom`) — any `/v1` server (Ollama, vLLM, LM Studio, …)
- Multi-step tool calls run in a server-side loop (up to `KaizenGo_AI_MAX_STEPS`,
  default 8).

The client uses `useRemoteThreadListRuntime` with a GraphQL-backed
`RemoteThreadListAdapter`/`ThreadHistoryAdapter` around `useChatRuntime` +
`AssistantChatTransport`, so the message thread, tool-call cards, streaming,
cancellation, composer, and saved thread list come from assistant-ui.

### Tool: `platform_shell`

The model gets one tool, `platform_shell(commands: string[])`, backed by the
existing runtime CLI (`internal/runtime/shell`). Each call accepts 1–12 complete
command lines (the legacy single `line` field is still accepted for saved
sessions). It executes commands against the live GraphQL schema with the
**caller's session context** (principal + active placement), so every inner
operation is ACL-checked exactly like the web terminal and native `kaizen` CLI:

- `help`, `apps`, `ls [app]`, `describe <app.op>`
- `query <app.op> ...`, `run <app.op> ...`
- `batch <changes-json>` (or a heredoc) — atomic multi-command writes backed by
  `platformSaveBatch`, including `{"$ref":"parent.id"}` parent→child links
- `gql <document> [variables-json]`
- `domain ...`, `workflow ...`, `job ...`, `plugins`

Tool calls and outputs are streamed as assistant-ui tool-call parts. The
`platform_shell` renderer is registered with assistant-ui's
`makeAssistantToolUI` (`AiPlatformToolUI.tsx`). Each tool card is **collapsed by
default** to a single summary line (status icon, tool, command, row count);
click it to expand. The system prompt strongly prefers one batched
`platform_shell` call for all commands needed in a step rather than separate
tool calls. Batched calls return a per-command `results` array; read-only
batches run concurrently (output order preserved), while batches containing a
state-change command run in order after approval. For atomic parent→child or
multi-command writes (like a purchase request with its lines), the assistant
uses the `batch` CLI command, which wraps `platformSaveBatch` in one Postgres
transaction with `{"$ref":"key.id"}` references between changes. Batch results
render as per-command sections with their own tables/key-value views, errors,
and action buttons. Query results with `data` render as tables or key/value
views instead of raw JSON dumps, with a text fallback for non-tabular output.
Large outputs and batch data are truncated server-side before being added to the
model context.

State-changing commands (`run` mutations, GraphQL mutations via `gql`, domain
edits/apply/import, workflow approvals/dismissals, job runs, app
install/upgrade) pause the turn with a `tool-approval-request`. If a batch
contains any state-changing command, the whole batch pauses once; its approval
card shows a structured overview for every command — operation name, humanized
argument grid, and a collapsible raw command — with **Approve** / **Deny**
controls; the AI SDK automatically resumes the conversation after the decision.
Denied commands are streamed as a denied tool result and never execute.
Successful state-changing commands mark their tool result as changed and
dispatch `kaizengo:app-updated`, which refreshes the active page, model views,
menus, placement options, and inbox. Read-only commands (`help`, `ls`,
`describe`, `query`, `open`, `domain show/list/diff/history/export`, etc.) run
immediately.
The system prompt instructs the model to always prefer batched `platform_shell`
calls (one command per `commands` entry; no `;`, `&&`, or pipes inside a line),
use `batch` for atomic parent+child writes (never separate `run` calls for the
same form save), discover operations and metadata with `describe <app.op>`
before selecting fields or mutating, and use `key=value` operation arguments
(only `--fields`, `--all`, and `--json` are flags). Avoid mutations unless the
user asks for them.

`platformCatalog` / `describe` are generated from the live spec and GraphQL
schema, so new apps, dynamically added fields, custom commands, enum values,
defaults, input-object fields, and operation descriptions are exposed to the
assistant without prompt changes. The prompt also documents list-query
search/filter/grouping (`q`, `searchIn`, `domain`, `groupBy`, `orderBy`,
`page`, `pageSize`), companion `*Count` / `*Groups` queries, saved filter
presets via `graphql.listViewPresets` / `saveListViewPreset`, UI
navigation via `open <app> [page]`, `open <app>.<model> [id=…] [--new]
[--new-tab]`, and data export via `export <app.list> [--fields …]
[--format csv|json]`. The client renders returned open/download actions as
clickable buttons in tool cards/terminal and waits for the user to click them
(no automatic navigation or download).

### Automatic live workspace context

On every `/api/ai/chat` request the server adds a compact, automatically generated
workspace context to the system prompt so the model rarely needs discovery tool
calls (`help`, `apps`, `ls`, `describe`):

- **Runtime CLI reference** from the live shell registry (`internal/runtime/shell`),
  so new commands/usage lines appear without prompt edits.
- **Accessible apps and operation names** from `engine.Catalog` (callback-scoped to
  the signed-in user's ACL), including the current app's route, title, summary,
  and queries/commands.
- **Current app operation catalog** with exact `query`/`run` command lines,
  argument names/types, allowed enum values, defaults, input-object fields,
  return types/fields, and descriptions. Operations related to the current model
  are listed first.
- **Current model field schema** resolved from the app spec (including from a
  custom page view such as `BoreholeList` when the page context only names a
  view), with required flags, enum values, relations, defaults, and computed /
  read-only / unique flags.
- **Current app navigation** from the ACL-filtered menu catalog, with page/view
  targets usable by `open <app> <page>`.
- **Current page context** supplied by the UI: path (including filter state),
  app/page/menu label, view, model, open record id, locale, and active
  company/site/project placement.

Sections are budgeted and truncated server-side (`internal/runtime/ai/context.go`;
~18k characters total, per-section limits) so the prompt stays compact and valid.
The prompt tells the model to prefer this context and only call discovery
commands for missing details or after writes that may change the schema. The
context is generated once per chat request and reuses the caller's request
context (principal, placement, ACL filters).

### Image attachments

Users can attach images with the composer button, drag-and-drop them onto the
composer, or paste screenshots directly into the input. PNG, JPEG, WebP, and GIF
images are accepted (up to 5 MB each and 4 images per message). Images are
inlined as base64 data URLs in the AI SDK message parts and sent to the
configured model as OpenAI-compatible `image_url` content; the selected model
must support vision inputs. Attachments render as thumbnails in the composer and
in the user message, and persist with saved sessions.

### Saved sessions (spec-driven `ai` app)

Sessions are a spec-driven app (`apps/ai`) exposed through the platform GraphQL
schema and ACL — not bespoke REST endpoints. The model is `ai.session` with
`title`, `messages` (JSON), and `messageCount`; the model is scoped to the
caller via ACL domains on `authorId = $user.id`:

- queries: `aiSessions`, `aiSession`
- mutations: `aiCreateSession`, `aiUpdateSession`, `aiDeleteSession`

The browser uses assistant-ui's thread-list feature rather than hand-rolled
session state: a custom `RemoteThreadListAdapter` and `ThreadHistoryAdapter`
back the runtime (`useRemoteThreadListRuntime` + `useChatRuntime`), while the
sidebar is rendered with `ThreadListPrimitive` / `ThreadListItemPrimitive`.
Titles are generated by assistant-ui's title adapter from the first user
message and written back with `aiUpdateSession`.

The only HTTP route for AI is `POST /api/ai/chat`, because the AI SDK UI message
stream is an SSE stream and this GraphQL server does not expose streaming
transports. Sessions, history, settings, and page context use GraphQL; the chat
request carries the current page context as JSON.

### Dock and full-page UI

The top-bar AI button toggles a resizable chat panel docked at the **bottom** or
on the **left/right side** (position, height, and width persist in
`localStorage` under `kaizengo:ai.panel`). Use the dock buttons in the panel
header to move it between bottom and side panes. The dock stays mounted while
navigating, so the conversation is preserved; its header has an **Open full
page** button for `/app/ai`. The full-page view has **Dock to panel** and
**Back to page** actions.

Both the AI panel and the terminal participate in the shell layout instead of
floating over the page: opening either shrinks the workspace region, so page
content stays above the panes and remains fully scrollable.

Because the dock is mounted once by the shell, `pageContext` always reflects
the page currently open behind it (and the page the user came from in full-page
mode): path (including query/filter state), app title, menu/page name, view,
model, open record id (`kgRecord`), locale, and active company/site/project
placement. The server adds it to the system prompt as data, so questions like
“what is on this page?” or “update this record” can be resolved against the
current workspace page.

## Configuration

The easiest way is **Settings → AI assistant** in the web app (Settings app).
It configures the provider, base URL, model, max tool steps, and API key. The
API key is never returned to the browser (only a masked hint), and settings are
persisted server-side in `.kaizengo/ai.json` (mode `0600`) unless
`KaizenGo_AI_CONFIG` points elsewhere.

Environment variables remain available as fallbacks when a field is not stored
in the settings file:

| Variable | Default | Purpose |
|----------|---------|---------|
| `KaizenGo_AI_PROVIDER` | `openai` (or inferred from base URL) | `openai`, `openrouter`, `opencode-go`, or `custom` |
| `KaizenGo_AI_MODEL` | `gpt-4o-mini` (OpenAI) / `openai/gpt-4o-mini` (OpenRouter) / `deepseek-v4.1-flash` (OpenCode Go) | Model id |
| `KaizenGo_AI_API_KEY` | — | Provider API key (required for OpenAI and OpenRouter) |
| `KaizenGo_AI_BASE_URL` | Provider default | Override base URL |
| `KaizenGo_AI_MAX_STEPS` | `8` | Max model/tool iterations per request (capped at 20) |
| `KaizenGo_AI_REFERER` | — | OpenRouter `HTTP-Referer` header |
| `KaizenGo_AI_CONFIG` | `.kaizengo/ai.json` | Persisted settings path |

`OPENAI_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`,
`OPENROUTER_MODEL`, `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`, and `OPENCODE_MODEL` are accepted as fallbacks.
A custom base URL may omit the API key.

Check readiness with the authenticated GraphQL query
`aiSettings { configured missingReason provider model }`. The AI dock displays
setup instructions when the server is not configured.

### GraphQL settings API

The settings app exposes:

```graphql
query { aiSettings { provider baseUrl model maxSteps hasApiKey apiKeyHint configured missingReason providers { id label defaultBaseUrl defaultModel requiresApiKey } } }
mutation {
  updateAiSettings(
    provider: "openrouter"
    model: "openai/gpt-4o-mini"
    maxSteps: 8
    apiKey: "sk-or-..."
  ) { provider baseUrl model maxSteps hasApiKey configured }
}
```

Leave `apiKey` blank to keep the stored key; pass `clearApiKey: true` to remove
it. `baseUrl` / `model` may be blank for OpenAI/OpenRouter to use provider
defaults; both are required for `custom`.

## Files

| Path | Role |
|------|------|
| `internal/runtime/ai` | Go handler, provider client, prompt/history conversion, tool approval gate, automatic live context builder (`context.go`), tests |
| `internal/spa/src/components/shell/AiChatDock.tsx` | assistant-ui dock/full-page component |
| `internal/spa/src/components/shell/AiPlatformToolUI.tsx` | `makeAssistantToolUI` result table, key/value view, approval controls |
| `internal/spa/src/lib/ai-panel.ts` | Dock open/height state + events |
| `internal/spa/src/lib/ai-page-context.ts` | Resolves current workspace page into `pageContext` |
| `internal/spa/src/lib/ai-sessions.ts` | GraphQL session client helpers |
| `internal/spa/src/lib/ai-attachments.ts` | Image attachment adapter (PNG/JPEG/WebP/GIF, 5 MB limit) |
| `internal/spa/src/lib/ai-threads.ts` | assistant-ui `RemoteThreadListAdapter` + history adapter |
| `internal/spa/src/lib/ai.ts` | GraphQL `aiSettings` status client |
| `apps/ai` | Spec-driven session model, queries, mutations, ACL, auto schema |
| `internal/spa/src/App.tsx` | `/ai` route, top-bar AI button, dock mount |
| `apps/settings/ai.go` | `aiSettings` / `updateAiSettings` GraphQL fields |
| `apps/settings/views/Ai.page.tsx` | Settings → AI assistant page |
