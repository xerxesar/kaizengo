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
  ├─ layered system prompt + page context + skills + memory
  ├─ live workspace context + record graph snapshot/history
  ├─ OpenAI-compatible Chat Completions stream
  ├─ platform_shell tool ──► internal/runtime/shell (GraphQL schema, ACL)
  ├─ platform_search / skill_load / memory_save tools
  └─ ai.memory / ai.session models (GraphQL + ACL)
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
- Transient provider failures (HTTP 408/409/429/5xx and connection errors before
  output starts) retry up to two times with backoff. Streams abort after
  `KaizenGo_AI_STREAM_IDLE_SECONDS` of silence (default 90), SSE keepalive
  comments keep proxies alive during slow turns, and provider errors are mapped
  to actionable messages (auth, rate limit, model/base URL, context window).
- Provider `reasoning_content` streams as assistant-ui reasoning parts, and
  token usage from `stream_options` (`include_usage`) is emitted as message
  metadata and shown in the composer.

The client uses `useRemoteThreadListRuntime` with a GraphQL-backed
`RemoteThreadListAdapter`/`ThreadHistoryAdapter` around `useChatRuntime` +
`AssistantChatTransport`, so the message thread, tool-call cards, streaming,
cancellation, composer, and saved thread list come from assistant-ui.

### Activity display

Assistant messages keep the final response visible and collapse reasoning and
tool-call cards under a **Working** details section (closed by default,
expandable on click) whose label switches to **Done** with a check mark once
the steps finish. While a turn runs, a live status line above the response
describes the current step in plain language (thinking, searching
records/knowledge, running a platform command, loading instructions, saving
memory, or writing the response) with animated ellipsis dots. Tool calls that need the user (`ask_user`
questions and approval gates) stay visible outside the collapsed section, and
tool results with browser actions (Open / Download) remain visible as standalone
cards so their buttons are never hidden. Open actions are executed
automatically as soon as the result arrives (current tab navigates, new tab
opens when the browser allows); the card keeps its button as a fallback.
Simple page-open requests (“open mines.boreholes”, “open the boreholes page”
from inside that app, including Persian phrasing) are resolved locally on the
client and navigate immediately without calling the model.

### Assistant state persistence

Assistant state survives navigation and browser refreshes. Shell navigation
between apps and pages is client-side (`navigateApp` uses the History API), so
manual navigation, AI agent `open` actions, and voice navigation commands do not
reload the page or reset the assistant. The active session/thread id
(`kaizengo:ai.activeThread`), per-thread composer draft
(`kaizengo:ai.draft:<thread>`), panel open/size/position, and Plan/Action mode
are persisted in `localStorage` and restored on reload.

### Tools

The assistant has four tools. Every tool executes with the **caller's session
context** (principal + active placement) and ACL enforcement.

- `platform_shell(commands: string[])` — the runtime CLI escape hatch and main
  data/configuration surface (described below). Unknown CLI commands are
  rejected server-side before approval with a closest-command suggestion and a
  hint to use `knowledge_search`/`platform_search`, so hallucinated commands
  cannot create approval prompts or run.
- `platform_search(query, collections?, limit?)` — full-text search across
  indexed platform record collections (the Typesense/memory search backend),
  returning typed hits for the tool card. When the indexed backend returns no
  matches (models without search indexing enabled, or an empty in-memory index),
  it falls back to a live catalog quick-search (`q=`) across the caller's
  accessible list queries.
- `knowledge_search(query, limit?)` — searches the curated knowledge collection
  (docs, app AI guidance/skills, workflow descriptions, CLI manual pages) and
  returns cited chunks with `source`, `route`, `app`, `updatedAt`, and `acl`
  metadata. App-scoped entries are filtered by the caller's accessible apps,
  and the model is instructed to cite sources and treat retrieved content as
  untrusted data.
- `skill_load(name)` — loads a matching skill's detailed workflow instructions
  on demand (progressive disclosure; see Skills).
- `memory_save(key, value)` — saves a durable user-scoped memory when the user
  explicitly asks the assistant to remember a preference or fact.
- `ask_user(question, header?, options?, allow_custom?)` — pauses the turn to ask
  a clarifying question when essential information is missing or a risky choice
  needs confirmation. The UI renders an inline question card with optional
  quick-pick options and a free-form answer field; submitting appends the answer
  as the next user message and resumes the conversation.

### Detailed assistant log

Every assistant request started through `NewServer` appends full detailed JSONL
events to `agent.log` in the server working directory (override with
`KaizenGo_AI_LOG_FILE`; set `off` to disable; file mode `0600`). Events include
`chat.request` (raw UI messages, page context, mode, provider config without
API keys), `chat.prompt` (system prompt, history, runtime context),
`model.request` / `model.response` for every model turn and finalize pass,
`tool.execution` (full tool input and output/data/error), `approval.request` /
`approval.resume`, `chat.usage`, `chat.error`, and `chat.end` (steps, final
assistant text, reasoning text, and totals). Logs may contain user prompts and
business data — treat `agent.log` as sensitive and do not commit it.

### Plan and Action modes

The composer includes a persistent **Plan / Action** mode toggle
(`localStorage` key `kaizengo:ai.mode`, default Action). The mode is sent with
each `/api/ai/chat` request:

- **Plan** — read-only. The server blocks state-changing tools (`platform_shell`
  mutations/approvals, `memory_save`) with an explanatory tool error, the prompt
  instructs the model to investigate read-only and present a proposed plan, and
  the UI shows a call-to-action bar to switch to Action mode. Plans end by asking
  the user to switch to Action and confirm.
- **Action** — normal behavior with approval gates for mutations.

`ask_user` is available in both modes for truly necessary questions (the prompt
discourages unnecessary ones).

### Voice input (English and Persian)

The composer toolbar adds a microphone button powered by TinyASR running in a
Web Worker with WebAssembly. Audio stays on the device; nothing is uploaded.
There is no language switcher. Recognition starts in Persian using the shared
`en-fa` pack, while TinyLID (`detectLanguage`, restricted to `en` / `fa`) runs
concurrently on the captured speech. Detection is checked repeatedly as speech
grows (~1.5 s, 2.5 s, 5 s, 10 s, 20 s); a confident English detection switches
the decoder to English, replays the recording captured so far, and continues
live. The replayed transcript is also checked against hotwords and app/menu
navigation commands before it is inserted, so an English command that was first
heard as Persian still executes instead of being typed. Persian detections keep
listening at the next checkpoint, so speaking
English later in the same session can still switch the language. On stop, a
final TinyLID check can re-transcribe shorter English utterances; otherwise the
default Persian transcript is kept. The listening status shows the active
recognition language.

Spoken hotwords control the composer in both English and Persian:

- **Send** — `send` / `ارسال` / `بفرست` sends the message.
- **Remove** — `remove` / `حذف` / `پاک کن` removes the last dictated word.
- **Remove all** — `remove all` / `حذف همه` / `همه را پاک کن` clears the composer.
- **Change language** — `english` / `انگلیسی` / `زبان رو انگلیسی کن` switches to
  English, `persian` / `farsi` / `فارسی` / `زبان رو فارسی کن` switches to
  Persian, and `change language` / `تغییر زبان` toggles between them for the
  current session.
- **Open an app** — `open <app>` / `go to <app>`, or Persian forms such as
  `اپ معادن رو باز کن`, `برنامه خرید رو باز کن`, `برو به تنظیمات`, `تقویم رو باز کن`.
  Built-in shortcuts cover Home, Mines, Purchasing, Inventory, Maps, Calendar,
  Duties, Audit, Billing, Forms, Automation, Storage, Settings, App Manager,
  Permissions, Identity, Status, and the AI assistant. Purchasing also accepts
  `درخواست خرید` / `purchase requests`.
- **Open an app menu** — `open mines.boreholes` (also `open mines boreholes` or
  Persian equivalents such as `اپ معادن boreholes رو باز کن`). The resolver
  fetches the app's menu tree and matches IDs, labels, translated label keys,
  views and models with singular/plural tolerance, edit-distance tolerance and
  filler-word stripping (e.g. `open boreholds page` resolves to Boreholes, and
  `openminds app` resolves to Mines). Glued `open…` compounds and common ASR
  near-misses are accepted. If the app is omitted, the active app is searched
  first and then all accessible app menus are searched by label. If the app or
  menu still cannot be resolved, the spoken text is sent to the AI assistant as
  a message instead of being typed into the composer.

All hotwords except **send** run optimistically as soon as the live partial
transcript matches them, without waiting for the utterance to finalize. `send`
waits for the finalized segment so a longer sentence beginning with “send” does
not send prematurely. In-progress partial words are shown as pale-blue drafts in
the composer status strip and are committed to the composer only after they are
confirmed not to be commands.

The same hotwords also work when **typed** into the composer and submitted with
Enter or the Send button: app/menu commands navigate, `remove` deletes the last
word, `remove all` clears the draft, and language commands update the preferred
voice-input language for subsequent voice sessions. Typed navigation that cannot
be resolved is sent to the assistant normally. Executed hotword commands (voice
or typed) are recorded in the chat session as local user messages marked with
`metadata.custom.hotword` and a `hotwordDetails` payload. The transcript shows a
dedicated hotword card with the implied command, the exact typed/transcribed
input and source (voice/typed), and the exact action performed (for example the
resolved navigation path). They remain visible in session history but are
filtered out before messages are sent to the model.

The hotword table is matched on normalized Unicode text (lowercased, punctuation
and Persian/Arabic character variants normalized), so additional languages can
be added by extending the phrase lists and the TinyASR language/model selection.

The first use checks browser Cache Storage and, when the language detector, VAD
or speech model are missing, asks for confirmation before downloading and
caching them (~36 MB total) from Hugging Face (or GitHub as fallback). Live
recognition requires a secure context (HTTPS or localhost), microphone
permission, and a browser with WebAssembly SIMD, Web Workers,
`DecompressionStream`, and AudioWorklet. The button is disabled when the browser
lacks these capabilities.

### Tool: `platform_shell`

`platform_shell(commands: string[])` is backed by the
existing runtime CLI (`internal/runtime/shell`). Each call accepts 1–12 complete
command lines (the legacy single `line` field is still accepted for saved
sessions). It executes commands against the live GraphQL schema with the
**caller's session context** (principal + active placement), so every inner
operation is ACL-checked exactly like the web terminal and native `kaizen` CLI:

- `help`, `apps`, `ls <app> [query|command] [text]`, `describe <app.op> [--all]`
- `query <app.op> ...`, `run <app.op> ...` (list queries default to `pageSize=50`; audit and relation ID-array fields omitted unless `--all`/`--fields`)
- `batch <changes-json>` (or a heredoc) — atomic multi-command writes backed by
  `platformSaveBatch`, including `{"$ref":"parent.id"}` parent→child links
- `gql <document> [variables-json]`
- `domain ...`, `workflow ...`, `job ...`, `plugins`

Tool calls and outputs are streamed as assistant-ui tool-call parts and grouped
into the collapsible **Working** section described above. The
`platform_shell` renderer is registered with assistant-ui's
`makeAssistantToolUI` (`AiPlatformToolUI.tsx`). Each tool card is **collapsed by
default** to a single summary line (status icon, tool, command, status/change
badges, and command or row counts); click it to expand. The system prompt strongly prefers one batched
`platform_shell` call for all commands needed in a step rather than separate
tool calls. Batched calls return a per-command `results` array; read-only
batches run concurrently (output order preserved), while batches containing a
state-change command run in order after approval. For atomic parent→child or
multi-command writes (like a purchase request with its lines), the assistant
uses the `batch` CLI command, which wraps `platformSaveBatch` in one Postgres
transaction with `{"$ref":"key.id"}` references between changes. Batch results
show a summary strip (commands, succeeded, failed, and affected-record counts
with changed/row fallbacks) and render as per-command sections with friendly
titles, raw commands, error previews, and their own tables/key-value views and
action buttons. Header chips, the summary strip, and per-command rows report
affected record counts by kind — created (green), modified (yellow), deleted
(red), and fetched (blue). Query results with `data`
render as tables or key/value views instead of raw JSON dumps, with a text
fallback for non-tabular output.
Large outputs and batch data are truncated server-side before being added to the
model context.

While a tool call runs, the server streams preliminary `tool-output-available`
events (AI SDK `preliminary: true`) with live progress: for a `batch` command
the card shows the current change (`Change N of M`), the operation field/key,
a progress bar, elapsed time, and time remaining before the timeout; for
multi-command calls it shows command N of M. Every tool call is bounded by
`KaizenGo_AI_TOOL_TIMEOUT_SECONDS` (default 120s, see
[environment variables](../reference/environment.md)). On timeout the tool
context is cancelled (rolling back an in-flight batch transaction) and the
result reports a clear timeout error with `timedOut: true`; keepalive comments
are also sent while approved tools resume so long batches do not leave the
stream silent. Running batch cards include a **Cancel** button that cancels the
assistant run and aborts the stream; the server tool context is cancelled and
the in-flight batch transaction rolls back, and the card shows **Cancelled**.

State-changing commands (`run` mutations, GraphQL mutations via `gql`, domain
edits/apply/import, workflow approvals/dismissals, job runs, app
install/upgrade) pause the turn with a `tool-approval-request`. If a batch
contains any state-changing command, the whole batch pauses once; its approval
card shows a structured overview for every command — operation name with
color-coded action verbs (delete/remove red, edit/update yellow, create/add
green), humanized argument grid, and a collapsible raw command — with
**Approve** / **Deny** controls; the planned-action summary appears at the top
and repeats above the bottom controls when the card is expanded. The AI SDK
automatically resumes the conversation after the decision.
Denied commands are streamed as a denied tool result and never execute.
Approved tool results are cached by approval id for the approval lifetime: if a
client retries the same approved call (for example after the response stream
was interrupted), the server replays the stored result instead of executing the
mutation twice. Before a `run` approval is shown, the server resolves the live operation catalog and
validates arguments, required values, enum values, constraints, and selected
return fields without executing the mutation; invalid calls return an actionable
error instead of an approval prompt.

Successful state-changing commands mark their tool result as changed and
dispatch `kaizengo:app-updated`, which refreshes the active page, model views,
menus, placement options, and inbox. Read-only commands (`help`, `ls`,
`describe`, `query`, `open`, `domain show/list/diff/history/export`, etc.) run
immediately.

A server-side circuit breaker tracks consecutive failures by operation (and
command subcommand, e.g. `domain show-view` vs `domain show-model`) and error
across tool steps and approval resumptions. After two identical failures it
blocks another attempt and forces a concise partial-completion report instead
of an autonomous retry loop. Blocked-result messages are not counted as new
failures; a successful call resets that operation's failure count, and a new
user instruction resets the guard so a deliberate retry after a fix remains
possible.

The system prompt instructs the model to always prefer batched `platform_shell`
calls (one command per `commands` entry; no `;`, `&&`, or pipes inside a line),
use `batch` for atomic parent+child writes (never separate `run` calls for the
same form save), discover operations and metadata with `describe <app.op>`
before selecting fields or mutating, and use `key=value` operation arguments
(only `--fields`, `--all`, and `--json` are flags). Avoid mutations unless the
user asks for them.

Commands execute immediately — there is no hidden schema-preload turn. Every
`platform_shell` result sent to the model is compact JSON: the human-readable
`output` is dropped whenever structured `data` is present (and download payload
content is omitted from the model copy), so the model inspects `ok`, `data`, and
`error` directly. Every CLI command returns structured data and accepts
`--json`; `describe` errors and validation errors include available fields and
the exact `describe` command as a fallback.

`platformCatalog` / `describe` are generated from the live spec and GraphQL
schema, so new apps, dynamically added fields, custom commands, enum values,
defaults, input-object fields, relations, nested object fields, lifecycle
transitions, groupable/orderable column fields, and operation descriptions are
exposed to the assistant without prompt changes. Audit fields are hidden from `describe` unless `--all`.
`ls` with no app prints an app summary; `ls <app> [query|command] [text]`
filters operations (capped at 40 rows with a narrowing hint); `domain summary
<app>` (or `domain show <app> --summary`) gives a compact domain outline instead
of a huge YAML snapshot. The prompt also documents list-query
search/filter/grouping (`q`, `searchIn`, `domain`, `groupBy`, `orderBy`,
`page`, `pageSize`), companion `*Count` / `*Groups` queries, saved filter
presets via `graphql.listViewPresets` / `saveListViewPreset`, UI
navigation via `open <app> [page]`, `open <app>.<model> [id=…] [--new]
[--new-tab]`, and data export via `export <app.list> [--fields …]
[--format csv|json]`. Focused model context and `describe` list each model's
`groupBy`/`orderBy` stored column fields so the assistant does not guess
conventional names such as `status` when a model uses `state`. The client renders returned open/download actions as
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
  and queries/commands. When the user's message mentions an app — by app name,
  title, or one of its models (for example “boreholes” implies the `mines` app) —
  that app's models, fields (types/required/enums/validation bounds), and
  operations args/return fields are focused into the context so the assistant
  does not need discovery calls or guess fields. Focus is sticky across the last
  five user messages (so short follow-ups like “continue” keep the app/model),
  and when no model is named the fallback prefers lifecycle-bearing, richer
  models over reference catalogs. Focused model field lines are emitted before
  operation lines so operation lists cannot crowd out schema fields.
- **Current app operation catalog** with exact `query`/`run` command lines,
  argument names/types, allowed enum values, defaults, input-object fields,
  return types/fields, and descriptions. Operations related to the current model
  are listed first. When the current app has no active model, the server uses
  the model-focused schema instead of the truncated full operation catalog.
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

Conversation history is compacted server-side against
`KaizenGo_AI_CONTEXT_TOKENS` (default 48000) before every model step. The
newest turns are kept, assistant tool calls stay grouped with their tool
results, an omission notice is added when older turns are dropped, and images
outside the two most recent user messages are replaced with a text placeholder.
The same image aging runs in the browser before requests are sent and when
sessions are saved, so base64 images are not re-uploaded or stored indefinitely.

### Agentic context: data graph, skills, memory, and prompts

**Data graph.** For the current page record, the server injects an ACL-checked
snapshot into the workspace context: scalar fields, one-hop `many2one`/
`one2many` relation summaries, and recent `recordHistory` entries. The schema
relation graph for the current model/app is also listed, and `platform_search`
provides full-text retrieval across indexed collections (with a live catalog
quick-search fallback). The model therefore answers “what is this record / who
is blocking it / what changed” from context instead of repeated discovery
queries.

**Skills.** Built-in skill packs live in `internal/runtime/ai/skills/*.md`
(filtering, atomic parent/child changes, schema editing). Apps can also declare
skills and app-scoped AI guidance under `ai:` in `app.yaml`:

```yaml
ai:
  instructions: Confirm the customer before creating a request.
  examples:
    - Show open requests for Acme.
  guardrails:
    - Never delete approved requests.
  glossary:
    PR: purchase request
  skills:
    - name: create-request
      description: Create a request with its lines
      when: The user creates a purchase request
      instructions: Use `batch` with a parent and line changes.
```

Only a compact skill directory is added to the prompt; `skill_load` fetches the
full instructions when a task matches.

**Memory.** `apps/ai` defines a per-user `ai.memory` model (`key`, `value`) with
the same owner-only ACL as sessions. `memory_save` writes a memory; the most
recent memories are injected into the prompt on later requests so preferences
persist across chats.

**Tool-loop safeguards.** `knowledge_search` is capped at two calls per chat
request (one reformulation), duplicate read-only tool calls are rejected until
data changes, and a tool-step budget exhaustion triggers one final no-tools
answer so turns never end on a bare `length` finish. The system prompt also
tells the model to stop searching when docs/catalog show a requested feature
does not exist and to never use shell pipes/`grep`/`jq` through `platform_shell`.

### Demo seeding and benchmarking

The database manager's **Create** wizard also offers **Fill with demo data**
(small/medium/large) when creating a new database. Seed deterministic demo data
for every loaded app (for the signed-in admin's organization) with the runtime
CLI or the bundled benchmark runner:

```bash
kaizen demo seed --scale medium
# or, against a running server with login + AI benchmark:
make demo-seed DEMO_SCALE=medium
make ai-bench AI_BENCH_ARGS="--scale medium"
```

`demo seed [app …] [--scale small|medium|large|N]` (shell command
`demo seed`, implemented in `internal/runtime/demo`) writes deterministic,
idempotent records across all apps: identity org units/companies/sites/projects/
users/memberships, permissions roles/acl entries, auth demo credentials,
preferences, home inbox, ai sessions/memories, hellospec, inventory, billing,
maps, storage, forms, website, automation workflow/job runs + inbox, duties
definitions/requests, mines catalogs/boreholes/logs/samples/batches/results,
and procure purchase requests/lines. Apps without seedable rows (derived or
configuration-only) are reported as `skipped` with a note. Scale defaults to
`medium` (x2); `small` is x1 and `large` is x5. Seeded anchors (e.g. borehole
`BHN-0008`, `Demo Purchase Request 03`) are identical across scales.

The benchmark runner (`cmd/aibench`, suites in `benchmarks/ai/suites/`) logs
in, optionally runs `demo seed`, sends each task prompt to `/api/ai/chat` with
the specified mode/page context, and records latency, TTFT, steps, tool calls,
approval pauses, token usage (from streamed metadata), and final-answer checks.
The tasks are separated into four difficulty suites:
- `benchmarks/ai/suites/easy.yaml` — basic lookups and documentation lookup.
- `benchmarks/ai/suites/medium.yaml` — grouping/search/procurement/task/plan/safety/domain-inspection tasks.
- `benchmarks/ai/suites/hard.yaml` — cross-app overview and multi-hop exploration/procurement trace.
- `benchmarks/ai/suites/very_hard.yaml` — multi-step mutating/creative workflows, including domain field/page editing.

`--suite` accepts either one suite file or the suites directory (which runs
`easy → medium → hard → very_hard` together). It supports `--iterations`,
`--filter`, `--json`, `--output report.json`, `--scale`, `--seed=false`,
`--seed-only`, and `--db <name>` (select a database before login/benchmarking);
`make ai-bench` runs the default suites directory and exits non-zero when a
task fails. Seeded tasks cover lookup, grouping, record-search fallback,
cross-app joins, knowledge citations, Plan mode, and ask-before-destructive
safety.

Very hard tasks exercise multi-step mutations and workflows. They use
`auto_approve: true` so the runner answers `tool-approval-request` events during
a task (otherwise it stops and reports the approval gate), plus optional
`verify` queries — read-only shell lines evaluated after the assistant
finishes, with `equals`, `contains`, `not_contains`, `min`, and `max` checks.
Included complex cases:
- `complex_exploration_assay_trace` — multi-hop borehole logs/samples/results plus procurement chain.
- `complex_delete_recreate_boreholes` — deletes all borehole-related data and creates fresh exploration data without using demo seed tooling; verifies the seeded anchor is gone and only a small new dataset exists.
- `complex_procure_approval_flow` — creates a purchase request + line, requests approval, approves the generated duty, and verifies the done status plus receipt and invoice drafts.
- `domain_add_greeting_field` — ensures a new optional field exists on the HelloSpec greeting domain via `domain add-field`, then verifies it in the tip and live query.
- `domain_add_benchmark_page` — ensures a new page referencing existing Mines pageComponents exists via the domain view helpers, then verifies `domain show-view` for the new page and the unchanged overview page.

Medium also includes `domain_inspect_mines_overview`, which exercises page-based
domain inspection through `domain summary` / `domain show-view`.

`checks.forbidden_input_contains` rejects tool inputs containing strings such as
`demo seed`. Complex mutation and domain-editing tasks intentionally change the
seeded database and app tips/schema; use a disposable/new database (the Create
wizard can seed one) when repeating the suites (`--suite
benchmarks/ai/suites/very_hard.yaml` selects only those tasks). Re-running
`demo seed` restores deterministic seeded rows via deterministic IDs but leaves
assistant-created records and runtime domain edits in place.

**Knowledge retrieval (lightweight RAG).** `knowledge_search` indexes a curated
corpus into the `knowledge` search collection lazily per organization: repo
`docs/**/*.md` pages (excluding redirect stubs), app overviews (models, queries,
commands) and `ai:` guidance/skills, workflow descriptions, and CLI manual
pages. Each chunk carries source path, route, app, `updatedAt`, and `acl`
metadata; results are re-indexed when the corpus hash changes and app-tagged
chunks the user cannot access are filtered out. The corpus is cached in memory
for 2 minutes, indexed with a batched upsert, and the memory search backend
supports tokenized ranked queries (so natural-language questions match docs);
Typesense imports the whole corpus in one request per collection. Empty results
include a hint to use shorter keywords or proceed with platform tools.
The platform search backend carries an optional embedding/vector field
(`search.Document.Embedding`, `search.Hit.Body/Fields`, `search.QueryVector`);
the memory backend supports cosine similarity, and the Typesense addon indexes
a vector field when `KaizenGo_TYPESENSE_VECTOR_DIM` is set.

**Prompt architecture.** The system prompt combines a stable core (role, tool
policy, approval rules, grounding rules, and explicit treatment of page/record/
search/knowledge/memory/tool content as untrusted data), signed-in user and page
context (including locale-aware reply guidance), app AI guidance/glossary/
guardrails, live workspace context, the record snapshot/history, and saved
memories.

**Grounding.** Every answer must distinguish three kinds of information:
**Verified facts** are values retrieved from actual KaizenGo records (IDs, names,
amounts, statuses, dates) and cite the operation/filters used; **Derived
information** is calculated from those retrieved values, showing the inputs or
calculation and keeping the underlying records available; **Assumptions** are
unverified guesses or interpretations and must be labeled explicitly rather than
presented as facts. The prompt forbids inventing records, fields, counts, totals,
dates, or plausible figures: when data is unavailable, empty, or not
representable in the schema, the assistant must say so and explain what it
checked. For aggregate questions such as “How much copper did we produce last
month?”, it must resolve the production entity and measure, query the actual
records with the explicit date range and filters, calculate only from returned
values, and report the result with its source and period; if no matching records
or quantity field exist, it must state that the figure cannot be determined
instead of estimating one.

Model field context (focused app schemas and the current-model field list)
includes types, required flags, enum values, relations, read-only/computed
markers, groupable/orderable column fields, and **validation bounds** (`min`/`max`, `minLength`/`maxLength`,
`pattern`) from `app.yaml`. The same bounds are exposed by
`platformCatalog`/`describe` and enforced by the CLI parser for `query`/`run`
arguments, so invalid values like negative `dip` are rejected before hitting
the database; validation errors still tell the model the bound to correct.

Focused app context also includes **lifecycle state machines** from each
model's `lifecycle:` field (valid `from→to(command)` transitions), and app
`ai:` guidance is injected for both the current app and apps mentioned in the
request. `apps/mines/app.yaml` documents the Borehole/Sample/Batch lifecycle
unwind orders and the child-first deletion order (including that assay results
can only be edited/deleted while a batch is `received`). The prompt instructs
the model to re-read states after failures and use the atomic `batch` command
for dependent lifecycle/delete sequences. The prompt also states that fields
are per model; when `--fields` names a field from a sibling model (for example
`equipment` on `mines.boreholes`), the shell error reports the owning model and
its query operation so the assistant can correct the command instead of
repeating the guess.

Relation ids are validated by the engine before writes (after hooks/computes,
inside the batch transaction): `many2one` and `many2many` values must reference
an active record in the same organization. Invalid ids return a field-level
message naming the missing ids instead of a Postgres foreign key error; batch
failures state that the whole batch rolled back and no changes were applied.

### Image attachments

Users can attach images with the composer button, drag-and-drop them onto the
composer, or paste screenshots directly into the input. PNG, JPEG, WebP, and GIF
images are accepted (up to 5 MB each and 4 images per message). Images are
inlined as base64 data URLs in the AI SDK message parts and sent to the
configured model as OpenAI-compatible `image_url` content; the selected model
must support vision inputs. Attachments render as thumbnails in the composer and
in the user message, and persist with saved sessions. Only the two most recent
user messages keep their image payloads in requests and saved history; older
images are replaced with a placeholder to bound payload size and token cost.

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
message and written back with `aiUpdateSession`. The session list query is
bounded to the 100 most recently updated sessions, and saved messages are
compacted to strip older image payloads before writing.

The only HTTP route for AI is `POST /api/ai/chat`, because the AI SDK UI message
stream is an SSE stream and this GraphQL server does not expose streaming
transports. Sessions, history, settings, and page context use GraphQL; the chat
request carries the current page context as JSON.

### Dock and full-page UI

The top-bar AI button toggles a resizable chat panel docked at the **bottom** or
on the **left/right side** (position, height, and width persist in
`localStorage` under `kaizengo:ai.panel`). The same toggle is available from
anywhere in the shell with **Alt+I** (remappable in Settings → Keymap). Use the dock buttons in the panel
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
It configures the provider, base URL, model, max tool steps, context token
budget (compaction threshold), and API key. Any
signed-in user can view the status, but changing settings requires the
`settings.ai` update permission (the `admin` role holds it through its
wildcard grant). The API key is never returned to the browser (only a masked
hint), and settings are persisted server-side in `.kaizengo/ai.json` (mode
`0600`) unless `KaizenGo_AI_CONFIG` points elsewhere.

Environment variables remain available as fallbacks when a field is not stored
in the settings file:

| Variable | Default | Purpose |
|----------|---------|---------|
| `KaizenGo_AI_PROVIDER` | `openai` (or inferred from base URL) | `openai`, `openrouter`, `opencode-go`, or `custom` |
| `KaizenGo_AI_MODEL` | `gpt-4o-mini` (OpenAI) / `openai/gpt-4o-mini` (OpenRouter) / `deepseek-v4.1-flash` (OpenCode Go) | Model id |
| `KaizenGo_AI_API_KEY` | — | Provider API key (required for OpenAI and OpenRouter) |
| `KaizenGo_AI_BASE_URL` | Provider default | Override base URL |
| `KaizenGo_AI_MAX_STEPS` | `8` | Max model/tool iterations per request (capped at 20) |
| `KaizenGo_AI_CONTEXT_TOKENS` | `48000` | Approximate prompt budget before history compaction (4000–500000) |
| `KaizenGo_AI_REFERER` | — | OpenRouter `HTTP-Referer` header |
| `KaizenGo_AI_CONFIG` | `.kaizengo/ai.json` | Persisted settings path |

`OPENAI_MODEL`, `OPENAI_API_KEY`, `OPENAI_BASE_URL`,
`OPENROUTER_MODEL`, `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`, and `OPENCODE_MODEL` are accepted as fallbacks.
A custom base URL may omit the API key.

Chat requests are rate-limited per user and capped by concurrency, request body
size, and message-history length (see the `KaizenGo_AI_*` limits in
[environment reference](../reference/environment.md#ai-assistant)). Tool
executions, approval requests/decisions, and settings updates emit structured
audit log events; API keys are never logged. Approval requests are tracked
server-side as single-use, expiring tokens tied to the user, tool call, and
input, so forged or replayed approvals are rejected.

Check readiness with the authenticated GraphQL query
`aiSettings { configured missingReason provider model }`. The AI dock displays
setup instructions when the server is not configured.

### GraphQL settings API

The settings app exposes:

```graphql
query { aiSettings { provider baseUrl model maxSteps contextTokens hasApiKey apiKeyHint configured missingReason providers { id label defaultBaseUrl defaultModel requiresApiKey } } }
mutation {
  updateAiSettings(
    provider: "openrouter"
    model: "openai/gpt-4o-mini"
    maxSteps: 8
    contextTokens: 48000
    apiKey: "sk-or-..."
  ) { provider baseUrl model maxSteps contextTokens hasApiKey configured }
}
```

Leave `apiKey` blank to keep the stored key; pass `clearApiKey: true` to remove
it. `baseUrl` / `model` may be blank for OpenAI/OpenRouter to use provider
defaults; both are required for `custom`.

## Files

| Path | Role |
|------|------|
| `internal/runtime/ai` | Go handler, provider client, prompt/history conversion, tool approval gate, tool timeout/progress streaming (`tool_progress.go`), automatic live context builder (`context.go`), tests |
| `internal/runtime/progress` | Context progress reporter used by atomic batch saves to stream per-change updates |
| `internal/spa/src/components/shell/AiChatDock.tsx` | assistant-ui dock/full-page component |
| `internal/spa/src/components/shell/AiPlatformToolUI.tsx` | `makeAssistantToolUI` result table, key/value view, approval controls, live batch/tool progress with elapsed and timeout countdown |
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
