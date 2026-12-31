# CLI

KaizenGo has two command-line surfaces with different jobs:

| Tool | Talks to | Use for |
|------|----------|---------|
| **Runtime CLI** — web terminal, command palette, native `kaizen` | A running server, over GraphQL only | Querying and changing business data, inspecting the catalog, changing [app domains](architecture.md#one-domain-pipeline-tip-revisions-git-like) |
| **`kaizengo`** | The source tree | Scaffolding apps, generating `__types__` and `template.pot` |

Everything except Go hooks can be done from the runtime CLI. Hooks live in compiled apps or [external Go apps](grpc-plugins.md).

## Runtime CLI

The grammar lives on the server (`internal/runtime/shell`). A client sends one line to the `platformShell(line: String!)` mutation and prints `output`. Each command compiles to GraphQL documents that run against the live schema with the caller's session, so ACL applies exactly as it does for the SPA.

```graphql
mutation { platformShell(line: "query crm.leads q=acme") { ok output data } }
query { platformShellCommands { name usage summary } }
```

`data` is the raw GraphQL result as a JSON string, for clients that want structured output.

### Commands

| Command | Description |
|---------|-------------|
| `help [command]` | Grouped command list or one command's usage |
| `man <command> [domain-sub]` | Longer manual (SYNOPSIS / DESCRIPTION / EXAMPLES) |
| `whoami` | Current user, org, and roles |
| `apps` | Apps with callable operations (compiled or dynamic) |
| `ls [app] [query\|command] [text]` | App summary, or filtered operations you are allowed to call |
| `describe <app.op> [--all]` | Arguments, typed fields (enums, relations, nested objects), lifecycle, and defaults |
| `query <app.op> [key=value …]` | Run a query (list queries default to `pageSize=50`) |
| `export <app.list> [key=value …] [--fields …] [--format csv\|json]` | Export rows as CSV (default) or JSON; web terminal/AI download the file, native `kaizen` prints it for redirection |
| `run <app.op> [key=value …]` | Run a command |
| `batch <changes-json>` | Run command mutations atomically in one transaction with `$ref` links |
| `demo seed [app …] [--scale small\|medium\|large\|N]` | Seed deterministic demo/benchmark data for loaded apps (admin; idempotent) |
| `open <app> [page]` / `open <app>.<model> [id=…] [--new] [--form=…] [--new-tab]` | Navigate the SPA to an app page/list, record form, or create form; `open .` targets the current page. Web terminal/AI execute the action; native `kaizen` returns it in `data` |
| `domain list [compiled\|dynamic]` | Every app's domain with tip revision, source, and load errors |
| `domain show <app> [--rev N] [--summary]` / `domain summary <app>` | Tip domain as YAML, one stored revision, or a compact outline (counts/models/names) |
| `domain summary <app>` | Counts, models, and names without the full YAML snapshot |
| `domain show-view\|show-component\|show-menu\|show-query\|show-command\|show-model\|show-policy <app> <name>` | One tip fragment as YAML (`show-view` reads `pages` on page-based apps and `views` on legacy domains; `show-component` reads a `pageComponents` widget) |
| `domain show-components <app>` | List pageComponents widgets (`id`, `kind`, `model`, `labelKey`) |
| `domain history <app>` | Tip revisions, newest first, with their changes |
| `domain conflicts <app>` | Pending tip-vs-code conflict paths after an upgrade |
| `domain rebase <app> [--force] [--dry-run]` | Three-way merge tip onto pending/current code; `--force` takes code on conflicts |
| `domain diff <<EOF … EOF` | Changes a full document would make (partial sections are rejected for compiled apps) |
| `domain apply [--dry-run] [--force] <<EOF … EOF` | Validate, migrate, store a full tip snapshot, and hot-mount (prefer focused helpers for single edits) |
| `domain apply <app> -ted` | Open web vim editor seeded with that app's tip |
| `domain add-field` / `set-field` / `remove-field` | Create, replace (incl. `--name` rename), or omit a model field (`--force` drops the column) |
| `domain add-index` / `set-index` / `remove-index` | Index helpers (`--force` drops the index) |
| `domain add-view` / `set-view` / `remove-view` | Add, edit, or remove a page/view (page-based apps use `pages`/`pageComponents`; legacy domains use `views`) |
| `domain add-component` / `set-component` / `remove-component` | Add, replace, or remove a `pageComponents` widget (overview chart, collection card, …); attach it to a page with `set-view` |
| `domain set-view\|set-menu\|set-query\|set-command … -ted` | Web terminal: vim YAML editor prefilled with the current fragment |
| `domain add-menu` / `set-menu` / `remove-menu` | Menu helpers |
| `domain add-query` / `set-query` / `remove-query` | Query helpers |
| `domain add-command` / `set-command` / `remove-command` | Command helpers |
| `domain revert <app> <revision> [--dry-run]` | Append a tip equal to that revision |
| `domain delete <app> [--dry-run]` | Soft-clear tip: compiled remounts code, dynamic unmounts; tables and history kept |
| `domain export [app …]` | Back up runtime tips as a YAML bundle |
| `domain import [--dry-run] <<EOF … EOF` | Restore a bundle (each tip becomes a new revision) |
| `plugins` | External Go apps loaded over gRPC |
| `workflow runs` / `show` / `notifications` / `approve` | Durable workflow runs and approval ack |
| `job runs` / `show <id>` / `run <app.name>` | Job occurrences, or run a job now without moving its schedule |
| `gql <document> [variables-json]` | Raw GraphQL escape hatch |

Operations are addressed as `app.name` (`crm.leads`) or by GraphQL field (`crmLeads`). Values after `key=` are coerced by the argument's GraphQL type: `Int`, `Float`, `Boolean`, lists as JSON (`["a","b"]`) or comma-separated (`a,b`), everything else as a string. Quote values with spaces or shell metacharacters (`;`, `|`, `&`): `title="Big deal"`. Pagination is `pageSize=50 page=1`, not `--pageSize`. Each shell line runs one command; separate commands with separate calls (or one command per line in piped stdin/host scripts) — `;`, `&&`, `||`, and `|` are rejected.

#### Atomic batches

`batch` exposes the same transactional save used by `KForm` (via the
`platformSaveBatch` mutation). Pass a JSON array of `{key?, field, args?}`
changes with one command per entry; `field` is an `app.op` command name from
`ls`/`describe`, `args` is an object (or JSON string), and
`{"$ref":"key.id"}` references an earlier change's result. Any failure rolls
back the whole transaction. Use a heredoc for readable multi-line JSON:

```text
batch <<EOF
[
  {"key":"parent","field":"procure.submitRequest","args":{"title":"Pumps","amount":1200}},
  {"field":"procure.createPurchaseRequestLine","args":{"requestId":{"$ref":"parent.id"},"catalogItemId":"c1","quantity":2}}
]
EOF
```

Result `data` is the JSON object of saved results keyed by change key. When run
through the AI assistant, batches stream per-change progress (current change,
operation field, elapsed time, and time remaining) and are bounded by
`KaizenGo_AI_TOOL_TIMEOUT_SECONDS` (see
[environment variables](../reference/environment.md)).

`describe <app.op>` is generated from the live catalog: new apps, runtime-added fields, custom commands, enum fields, input objects, and root fields automatically show their arguments, allowed `values`, defaults, descriptions, typed return fields, model lifecycle transitions, and `groupable/orderable fields` for list/group operations. `groupBy` and `orderBy` accept only those stored column fields (for example `state` on a model whose lifecycle field is named `state`, not `status`); invalid values fail before the GraphQL request with the field list. Return fields include types, enum values, relation targets (`relation -> app.model`), readonly/computed flags, and nested object fields; audit fields (`orgId`, `authorId`, `deleted`, `createdAt`, `updatedAt`) are hidden unless `--all` is passed. Set `--fields` only to names listed in `describe`; unknown fields fail before the request is sent. Unknown-field errors list a preview of available fields, suggest a close match, or point to the sibling model that owns the field (for example `equipment` belongs to a drilling, not a borehole). Every command supports `--json` to print its structured data payload.

`demo seed [app …] [--scale small|medium|large|N]` creates a deterministic, idempotent benchmark dataset across all loaded apps for the signed-in admin's organization. Records use deterministic IDs and stable seed keys, so reruns skip existing rows; `--scale` controls volume (default `medium` = x2, `small` = x1, `large` = x5). Apps without seedable rows report a skipped note. See [AI assistant](../apps/ai.md#demo-seeding-and-benchmarking) for the benchmark suite.

#### Search, filtering, grouping, sorting, pagination

Everything the SPA search/filter/group toolbar can do is callable through list query arguments:

| Arg | Meaning |
|-----|---------|
| `q=text` | Quick search: case-insensitive substring across `searchIn` fields (default: string/code/enum fields) |
| `searchIn=a,b` | Restrict `q` to these fields |
| `domain='JSON'` | Odoo-style polish domain: JSON array of `[field, op, value]` leaves (flat list is AND); prefix `\|`, `&`, `!` for OR/AND/NOT trees; dotted relation paths like `boreholeId.code`; ops `= != > < >= <= like ilike in "not in" "is set" "is not set"`. Field names, operators, and enum values are validated before the request is sent |
| `groupBy=a,b` | Group/order rows by nested groups of stored column fields; use the companion `<list>Groups` query for `{ values count }` buckets (`groupBy` is required on `*Groups`) |
| `orderBy=f,f:desc` | Sort tokens: `field`, `field:asc`, or `field:desc` |
| `page=2 pageSize=50` | 1-based pagination; `query` defaults to `pageSize=50`, while `export` returns all matching rows |

Companion queries `<list>Count` (same filters, total Int) and `<list>Groups` (same filters + `groupBy`, bucket counts) are registered automatically for every list query and appear in `ls` / `describe`. `man query`, `man search`, `man filter`, `man group`, and `man ls` contain syntax and examples. `ls` with no app prints the app summary; `ls <app> [query|command] [text]` filters operations (capped at 40 rows with a narrowing hint). `describe` hides audit fields unless `--all`; `query` omits audit fields and relation ID-array fields (e.g. `sampleIds`) unless `--all` or `--fields` names them.

UI saved filter templates are exposed as platform catalog operations under `graphql`: `query graphql.listViewPresets model=<app.model>`, `query graphql.defaultListViewPreset model=<app.model>`, `run graphql.saveListViewPreset input='{"model":"...","name":"...","domain":"[[\"field\",\"=\",\"value\"]]"}'`, and `run graphql.deleteListViewPreset id=<id>`. `describe graphql.saveListViewPreset` lists the input-object fields. App-defined view presets are in `<app>Views.filterPresets` (e.g. `gql '{ minesViews { name filterPresets { id label domain q searchIn groupBy } } }'`).

```text
query mines.samples q=BH searchIn=code,place page=1 pageSize=25
query mines.samples domain='[["place","=","North"],["recovery",">=",80]]'
query mines.samples domain='["|",["place","=","North"],["place","=","South"]]'
query mines.samples groupBy=place,rockType
query mines.samplesGroups groupBy=place,rockType
query mines.samplesCount domain='[["place","=","North"]]'
```

#### Exporting CSV and JSON

`export` runs the same list query arguments as `query` (search/filter/group/sort/pagination) and serializes the result like the SPA table export (UTF-8 BOM, RFC 4180 CSV quoting, arrays joined with `, `):

```text
export mines.boreholes --fields code,name,holeNumber,depth,state
export mines.boreholes q=24 --fields id,name,holeNumber
export mines.boreholes domain='[["holeType","=","core"]]' --fields code,name
export mines.samples --format json
export mines.samples --json
kaizen export mines.boreholes --fields id,name > boreholes.csv
```

`--format csv` is the default; `--format json` or `--json` produces JSON. In the web terminal and AI assistant the result carries a `download` action, so the browser shows a **Download CSV/JSON** button and downloads the file when clicked; native `kaizen` prints the content for shell redirection.

#### Opening pages and forms

`open` emits a typed navigation action (`data.action = { type: "open", target, newTab }`) so the web terminal and AI assistant drive the SPA without duplicating route logic; semantic targets resolve against the live views/menus catalog:

```text
open mines                              # app root (default page)
open mines BoreholeList                 # menu route, menu id, view name, or form screen
open mines.borehole                     # model collection/list page
open mines.borehole id=<id>             # record form in its list/form screen
open mines.borehole id=<id> --form=BoreholeForm
open mines.borehole --new               # create form screen
open mines.borehole --new --new-tab     # new tab
open /app/mines/borehole_list --new-tab
open . --new-tab                        # current page in a new tab
```

Targets: `<app>`, `<app> <page>`, `<app>.<model>`, `<app>.<model> id=<id>`, `<app>.<model> --new`, `/app/...`, or `.`/`current`. Flags: `--new-tab` (`--tab`), `--new`, `--form=<view>`. In the web terminal and AI assistant the action is shown as an **Open / Open in new tab** button and waits for a user click (new-tab clicks reserve the tab before async resolution, avoiding popup blockers). Native `kaizen` prints the action descriptor (use `--json` for the raw object).

| Flag | Effect |
|------|--------|
| `--fields a,b` | Select only these return fields (comma- or space-separated) |
| `--all` | Include audit fields (`orgId`, `authorId`, `createdAt`, …); `describe --all` also shows them |
| `--json` | Global flag on every command: print its structured data as JSON |

Primary multi-line bodies use a heredoc: the first line ends in `<<TAG`, the body follows, and a line containing only `TAG` ends it. Flag values use `=` (bash-like quotes); they may span lines inside open quotes or with a trailing `\`, but when a heredoc is open on the first line, later newlines belong to that body — so `--migrate=` must be closed on the first line if you also pass a tip heredoc.

In the **web terminal**, `-ted` / `--ted` on `set-view`, `set-menu`, `set-query`, `set-command`, or `apply <app>` opens a CodeMirror vim editor seeded with the current YAML. Save with `:wq` (or Apply); cancel with `:q`. Native `kaizen` prints the seed and expects a heredoc instead.

```text
domain apply <<EOF
name: crm
title: CRM
summary: Leads defined at runtime
models:
  - name: lead
    fields:
      - { name: title, type: string, required: true }
      - { name: amount, type: number }
queries:
  - { name: leads, list: lead }
commands:
  - { name: addLead, create: lead }
EOF

run crm.addLead title="Acme deal" amount=1200
query crm.leads --fields title,amount
```

#### Editing any app's domain (including compiled)

Compiled and dynamic apps work the same way: helpers read the tip, patch it, and apply a new full snapshot. Soft removes omit entities from the API but keep Postgres objects; pass `--force` to `DROP` columns/indexes/junctions.

```text
domain add-field hellospec.greeting okok string --indexed
domain set-field hellospec.greeting okok string --name ok   # tip + default migrate-pre RENAME
domain set-view hellospec GreetingForm <<EOF
layout: column
components:
  - id: form
    kind: form
    model: greeting
    view:
      col:
        - group:
            labelKey: hellospec.menu.group
            col:
              - html:
                  tag: div
                  columns: 2
                  children:
                    - { field: message, span: 2, widget: textarea }
                    - { field: mood }
                    - { field: internalNote }
                    - { field: ok }
EOF
domain remove-field hellospec.greeting ok          # soft: column kept
domain remove-field hellospec.greeting ok --force  # DROP COLUMN
domain add-index crm.lead stage,title --unique --name lead_stage
domain add-view crm LeadBoard collection --model lead <<EOF
defaultView: table
views: [table, kanban]
columns:
  - field: title
    width: 2fr
    order: 1
EOF
```

| Flag | Effect |
|------|--------|
| `--required` / `--indexed` / `--unique` / `--readonly` | Same as the field keys in `app.yaml` |
| `--on-delete restrict\|setnull\|cascade` | `many2one` foreign-key action (`setnull` is stored as `set null`) |
| `--values a,b` | Enum values |
| `--relation app.model` | Target of a relation field |
| `--compute expr` / `--related path` / `--depends a,b` | Computed field, related path, or dependency list |
| `--store` / `--no-store` | Persist a computed field, or fill it on read |
| `--name` | On `set-field`: rename the field (rewrites view/search/index refs; default `--migrate-pre` RENAME). On indexes: index name |
| `--method btree\|hash\|gin` | Index method |
| `--include a,b` | Covering columns on a btree index |
| `--where "col = 'v'"` | Partial index predicate (`column = value` or `column <> value`, joined with `AND`) |
| `--model` / `--path` | Dynamic view model or hardcoded page path |
| `--dry-run` | Print the changes without applying |
| `--force` | Real DDL drops / allow type rewrites on apply |
| `--migrate-pre=SQL` | Data migration SQL **before** additive DDL (e.g. `RENAME COLUMN`) |
| `--migrate=SQL` / `--migrate-post=SQL` | Data migration SQL **after** additive DDL (backfill); `--migrate` is an alias of `--migrate-post` |
| `--migrate-go <name>` | Compiled Go migration (post phase) via `Domains.RegisterDomainMigration` |
| `--no-migrate` | Skip the data-migration prompt (accept empty/default columns / soft omit) |

Apply order: **migrate-pre → additive DDL → migrate-post / migrate-go → force drops**. Field adds/removes/type changes require an explicit migration choice unless you use `set-field --name` (which defaults to a pre `RENAME COLUMN`). Prefer `--migrate="…"` for post backfills (open quotes or `\` for multi-line SQL).

```text
# rename field in tip + DB (default migrate-pre)
domain set-field hellospec.greeting okok string --name ok

# backfill after adding a column (post)
domain add-field hellospec.greeting ok string --migrate="UPDATE greetings SET ok = okok || '$' WHERE ok = '';"

# multi-line post SQL
domain add-field hellospec.greeting ok string --migrate="
UPDATE greetings SET ok = okok || '$' WHERE ok = '';
"

# or accept the empty/default column
domain add-field hellospec.greeting ok string --no-migrate

# tip heredoc + explicit pre rename
domain apply --migrate-pre="ALTER TABLE greetings RENAME COLUMN okok TO ok;" <<EOF
name: hellospec
…
EOF
```

View/menu-only tip edits do not ask for migrate. For larger edits, run `domain show hellospec`, edit the YAML, then `domain diff` and `domain apply` (with `--migrate-pre` / `--migrate` / `--no-migrate` when models change). Go hook `extends` and component exports stay in code.

#### Revisions (git-like)

Each apply appends a **revision**: a full tip snapshot. `domain history` is `git log`; `domain show --rev N` is `git show`; `domain revert N` appends a new tip equal to that snapshot.

When you upgrade KaizenGo and compiled `app.yaml` changed under a tip that already has runtime edits, boot three-way-merges against the last code snapshot: a `source=compiled` tip, a `source=baseline` row from the previous clean rebase, or a legacy base layer. A rebase tip is not that ancestor. Clean paths apply automatically; real conflicts quarantine the app on its old tip. Incoming code is **not** tip until rebase. A clean merge stamps the installed version; a conflict, migration-file drift, or a data-migrate gate leaves the stamp until it is resolved:

```text
domain list                          # rebaseStatus / conflictCount
domain conflicts hellospec
domain rebase hellospec --dry-run
domain rebase hellospec              # fails while conflicts remain
domain rebase hellospec --force      # take code on every conflict path
domain revert hellospec 1            # always available escape hatch
```

Visual resolution: open the app in **App Manager**. A clean upgrade stamps itself at platform start. A conflict stays unstamped until each path is chosen on that app's page. Data migrations for a domain document you are applying are on the same page. The web terminal opens that page on rebase conflicts and on a data-migration gate. A migrate gate also stashes the proposed tip server-side (`platformDomainMigratePending`), so opening the app page later (including after the native CLI) still fills the proposed document. Conflicts are three-way (ancestor / tip / code) with per-path Keep tip or Take code. Data migrate offers guided actions (rename / backfill / skip / custom) plus advanced pre/post SQL. Step-by-step test scenarios: [Domains UI](domains-revisions.md).

```text
domain history hellospec
domain show hellospec --rev 2
domain revert hellospec 1
kaizen domain export > domains.yaml
kaizen -f domains.yaml domain import --dry-run
```

### Web terminal and command palette

Both are part of the core shell (`internal/spa/src/components/shell/`) and use `@/lib/platform-shell`.

| Key | Binding id | Opens |
|-----|------------|-------|
| `Alt+K` | `command_palette` | Command palette: apps, in-app menu pages, catalog operations, and terminal commands, filtered as you type |
| `Alt+T` | `toggle_terminal` | Bottom terminal panel |
| `Alt+Shift+T` | `terminal_fullscreen` | Toggle terminal fullscreen (also a maximize button in the panel) |
| `Alt+I` | `toggle_ai` | Toggle the AI assistant panel (`open-ai` shell button) |

These bindings are declared in `apps/home/keymap.yaml` and can be remapped in Settings → Keymap.

- In the palette, app-menu entries search the full parent path (app + folders + page label) and open that page inside its app. Enter on a query without required arguments runs it in the terminal. Any other operation opens the terminal prefilled (`run crm.addLead `). Enter on an unmatched filter runs the text as a shell line.
- Terminal UI state (open, height, fullscreen, scrollback, draft input) persists in `localStorage` (`kaizengo:terminal.state`) across refresh. Drag the top edge to resize.
- Tab completes commands, domain subcommands (`show-view`, `set-view`, …), `app.op` targets, tip fragment names, and common flags (`-ted`, migrate flags). Up/Down walk command history (`kaizengo:terminal.history`). Ctrl+L or `clear` clears scrollback. Esc leaves fullscreen first, then closes. Enter inserts a newline while input is pending (open heredoc, unclosed quote, or trailing `\`).
- `help` groups commands; `man domain` / `man domain set-view` print longer docs.
- After `domain apply`, `add-field`, `set-view`, `revert`, `delete`, or `import`, the terminal refreshes its completion catalog and the Apps menu.

### Native CLI (`kaizen`)

`kaizen` is a thin client over the same mutation. It signs in with email and password, stores the session cookie, and sends lines to `platformShell`.

```bash
make kaizen
# → bin/kaizen

kaizen --db main login --email admin@kaizengo.local     # prompts for the password
kaizen query crm.leads --fields title,amount
kaizen run crm.addLead 'title=Big deal' amount=1200
kaizen -f crm.yaml domain apply --dry-run               # file becomes the heredoc body
kaizen --json query crm.leadsCount
kaizen                                                  # interactive prompt; heredoc / quotes / \ span lines
kaizen logout
```

Global flags go before the command:

| Flag / env | Default | Description |
|------------|---------|-------------|
| `--url` / `KAIZEN_URL` | `http://localhost:8080` | Server base URL |
| `--db` / `KAIZEN_DB` | (remembered from login) | Database to select when signing in |
| `-f <file>` | — | Append a file as the heredoc body (`-` for stdin) |
| `--json` | off | Print the GraphQL `data` payload instead of the text output |

`login` also reads `KAIZEN_EMAIL` / `KAIZEN_PASSWORD`. The session (session and database cookies) is saved in the user config directory (`~/.config/kaizen/session.json` on Linux), keyed by URL. Each argument after the command is one token, so shell quoting works as expected. The exit code is 1 when the server reports an error. Piped stdin runs line by line, which makes scripts possible: `kaizen < setup.kz`.

The catalog covers every GraphQL root field. Besides each app's spec operations, helper fields are attributed to their app (`crm.leadsCount`, `crm.leadsGroups groupBy=stage`), and hand-registered fields live under `graphql` (`query graphql.settings`, `run graphql.updateSettings locale=fa`). Input-object arguments take JSON (`input='{"model":"crm.lead","label":"Won"}'`).

## Scaffolding (`kaizengo`)

```bash
make cli
# → bin/kaizengo
```

### `kaizengo new-app`

Bootstraps `apps/<name>/`, writes React view stubs, and registers a blank import in `apps/apps.go`.

```bash
kaizengo new-app <name> [flags]
```

| Flag | Default | Description |
|------|---------|-------------|
| `--type` | `react` | UI type (`react` only; `solid` is accepted as an alias) |
| `--title` | Title-cased name | Apps menu label |
| `--summary` | `"<title> app"` | Manifest summary |
| `--with-graphql` | off | Sample Query field `<pkg>Ping` plus a client call |
| `--event-sourced` | `true` | Scaffold an appspec app with models and migrations (legacy flag name) |
| `--addon` | off | Cross-app addon (extension points, no views) |

```bash
./bin/kaizengo new-app notes --title Notes
make spa-build
go run ./cmd/server
# Sign in → Apps → Notes, or http://localhost:8080/app/notes
```

What gets created:

```text
apps/<name>/
  app.yaml
  module.go              # engine.New one-liner
  hooks.go
  migrations/
  locale/
  views/*.page.tsx       # list/form pages for the core shell
```

Views compile into the central SPA (`internal/spa`); there is no per-app Vite bundle.

Follow-ups:

1. Use `@/k` (`KTable`, `KForm`, `useKQuery`) and `@/lib` in views.
2. Edit `apps/<name>/app.yaml` models and views; avoid hand-written services unless you need custom domain rules.
3. Grant the app's resources in permissions for non-admin roles.

To try a domain without scaffolding or restarting, use `domain apply` from the runtime CLI instead.

Name rules: `^[a-z][a-z0-9_]*$`; `home` and `apps` are reserved.

### `kaizengo gen-types [app]`

Generates `apps/<app>/__types__` (Go and TypeScript) and `locale/template.pot` from `app.yaml` and sources. `make generate` runs it for every app.

### `kaizengo version`

Prints the CLI version.
