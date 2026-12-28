# Platform

Systems an app is built against. The layer model is [Architecture](architecture.md). Repo workflow is [Development](development/index.md).

| Guide | Use when you need to… |
|-------|------------------------|
| [Apps](apps.md) | Register an app, install and upgrade it, use the Host bag |
| [Auth, identity, and permissions](auth.md) | Sessions, login, users, orgs |
| [ACL](acl.md) | Resource ids, `security.yaml`, enforcement |
| [Capabilities](capabilities.md) | `provides` / `uses` and the identity user contract |
| [GraphQL](graphql.md) | The runtime field registry and auth-aware clients |
| [CLI](cli.md) | Web terminal, native `kaizen`, and `kaizengo` scaffolding |
| [External Go apps](grpc-plugins.md) | Domain, hooks, and handlers over go-plugin + gRPC |

Time, calendars, localization, and the settings UI are [Platform APIs](development/platform.md).

## Workflows

The runner is `internal/platform/workflow`. Run, step, notification, and mail rows are in the `kaizengo` schema. Each step is `pending`, `leased`, `waiting`, `succeeded`, or `failed`. A failure is stored, the requester and `role:admin` are told, and later steps stay pending.

Definitions are `workflows:` on the app that owns the process. A step is one of `notify` (tell an audience and continue), `hold` (pause until a CQRS `command:` succeeds, like a per-run trigger), `task` (pause for the task app; references a named task or defines one inline with a kind, escalation, and triggers), `command`, `query`, `condition` (compare a field to a value and follow yes/no edges), or `job` (schedule timer: arms on `input: run`, ticks on `schedule`, and each tick runs the steps on its **out** edges when the step has no inline action; optional inline `to`/`message` or `command` still runs in the job engine instead). Without `flow.edges`, steps run in list order; with a graph, the runner follows `flow.edges` (1→many fan-out, many→1 with `join: all|any` on the target step). Edges into job steps use `input: run` (default) or `input: release` to disarm a persistent job. Commands and queries are named (`inventory.createReceiptDraft`). The runner calls them in-process, as the user who started the run. Hooks only start work when a command succeeds; they are not the step body.

Each run stores a deep snapshot of its workflow definition and the app's domain **revision** at start (`definition_revision` on `kaizengo.workflow_run`). In-flight runs keep following that snapshot when Definitions change on the tip.

An audience is `role:<permissions role name>`, `user:<id>`, or a `$.input` / `$.context` / `$.steps` path that resolves to a user id. `role:` is looked up on `permissions.role` and `permissions.user_role` in the run's org. Each matched user gets a notification and a mail row. Notifications include **links** to context records (primary subjects and rows created on command steps) so the shell can open the business form directly. The shell inbox shows only the signed-in user's rows. Human gates use `task` steps (delegated to the **task** app; `taskKind` defaults to `approval` and also supports `quality_control`, `review`, `query`, `contact`, and `report`) or hold steps bound to domain commands (not `workflowApprove` on the run). Task requests are gated on lifecycle transitions: a model cannot leave a guarded status while a request is pending or a configured task targeting that status is not approved. Forms for models targeted by a task step in the same app get an auto-injected **Tasks** pane beside History (approval cards with approve/reject actions); apps may also declare an explicit `kind: tasks` component, and generic record pages show the pane whenever the task app is loaded. A step may set `status:` and the workflow may set `record:` so the runner writes that enum (and the run id) back onto the business record.

Each run keeps a **context**: `subjects` (starting record or records for batch triggers — pass `ids` on the trigger command) and `records` (named refs, including the owning `app.model` subject and per-step command outputs). Step args may use `$.context.records.<key>.id` as well as `$.input` and `$.steps`.

Spec screens may declare **`actions:`** on a collection or form component: each action names a CQRS `command`, optional `args`, `domain` (visibility on the current row), and `variant: danger`. Commands bound to a model lifecycle transition automatically inherit the transition's `from` states in that domain; action metadata also carries server-resolved `canExecute` so unauthorized buttons are hidden. `KCollection` renders them in the table actions column; `KForm` renders them in the shell page title header (save stays in the form footer when the form is editable). They run the command and refresh sibling collections on success.

`apps/automation` exposes CQRS `automationRuns`, `automationRun`, `automationDismissRun`, `automationJobRuns`, and `automationJobRun`, plus inbox helpers `workflowNotifications`, `workflowInbox`, `workflowMarkRead`, `workflowMarkAllRead`, and legacy `workflowApprove`. Mutations `jobRun` and `jobEnqueue` enqueue scheduled jobs. The shell command is `workflow`. Runs are the **Runs** screen for inspection. The shell bell uses `workflowInbox`; **Notifications** and **Mail** are Home menu screens (`homeNotifications`, `homeMails`, …). The **Definitions** screen (workflow editor) is a React Flow canvas (`@/lib/xyflow` over `internal/spa/vendor/xyflow`): it loads an app's tip, edits `workflows:`, and saves with `platformSetWorkflows`. Connect nodes top→bottom; condition branches use yes/no handles; job nodes use run/release inputs. Node positions live under `flow.layout` (`x`/`y`/`w`/`h`; `r` is clockwise quarter-turns of connection handles; `f` swaps yes/no on a condition). Edge routing uses `offsets` on each edge (`[along1, cross, along2]`). The canvas fills the editor pane. A trigger is either `command:` (start after that command succeeds) or `schedule:` (5-field cron, UTC) with `as:`. A **Job** step with `persist: true` repeats on `schedule` until the run finishes or a **release** edge disarms it.

The compiled samples are `procure` (request list, status stepper; `requestApproval` moves a request draft → inprogress and the workflow waits on a `task` step of kind `approval` named `Purchase Approval`, decided through the **task** app), `inventory` (receipt drafts), and `billing` (invoice drafts). Pass `failReceipt: true` on submit to leave the run failed on the receipt step with no invoice. The purchase sample addresses `role:admin`, which is a permissions role name, not the seeded `admin` role.

## Jobs

The scheduler is `internal/platform/job`, opened for each database next to the workflow runner. Definitions are `jobs:` on the owning app. A job has one action: `command`, `query`, `workflow` (start that workflow), or `notify` (`to` and `message`, written to the workflow inbox). `schedule` is a 5-field cron in UTC; omit it for a background job that runs only when enqueued. `as` is required for `command`, `query`, and `workflow` because a schedule has no signed-in caller. An app that declares `jobs:` or a job step lists `uses: [jobs.engine]`. The automation app provides `workflow.engine` and `jobs.engine`.

The product surface is the Automation app (`apps/automation`, route `/app/automation`). Menus are **Workflows** (Definitions, Runs) and **Jobs** (Definitions, Runs). Definitions load an app tip and save with `platformSetJobs`, which replaces only `jobs:`. Runs are a virtual model over `kaizengo.job_run`. A click opens the run in a dialog, with **Run now** on a failed row.

Each tick (about 1s) fires a due time that is at most one minute late. A due time older than that is a missed start: the runner inserts a failed run and does not execute it. `error` is `job failed to start on time, you can run it manually now`. One failed row is stored per missed occurrence, capped at 48, and `next_run_at` moves to the next future time. **Run now** (`jobRun`) starts a new run as the signed-in user and does not move the schedule. Scheduled work is once per organization. The shell command is `job runs` / `show` / `run <app.name>`.

The cross-app addon design is a roadmap: [Extension platform plan](extension-platform.md).
