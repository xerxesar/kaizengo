# Workflows and jobs

How KaizenGo declares and runs durable workflow processes and scheduled/background jobs. The Automation app is the user-facing surface ([Automation app](../apps/automation.md)); human gates are delegated to the Duties app ([Duties app](../apps/duties.md)); the compiled purchase sample uses both ([Purchasing app](../apps/procure.md)).

## Workflows

The runner is `internal/platform/workflow`. Run, step, notification, and mail rows live in the `kaizengo` schema. Each step is `pending`, `leased`, `waiting`, `succeeded`, or `failed`. A failure is stored, the requester and `role:admin` are told, and later steps stay pending.

Definitions are `workflows:` on the app that owns the process.

### Steps and triggers

A step is one of:

| Step type | Behavior |
|---|---|
| `notify` | Tell an audience and continue |
| `hold` | Pause until a CQRS `command:` succeeds (per-run trigger) |
| `duty` | Pause for the Duties app; references a named duty or defines one inline with a kind, escalation, and triggers |
| `command` | Call a CQRS command by `app.name` |
| `query` | Call a CQRS query by `app.name` |
| `condition` | Compare a field to a value and follow yes/no edges |
| `job` | Schedule timer: arms on `input: run`, ticks on `schedule`; each tick runs steps on its **out** edges when the step has no inline action. Optional inline `to`/`message` or `command` still runs in the job engine instead |

Without `flow.edges`, steps run in list order. With a graph, the runner follows `flow.edges` (1→many fan-out, many→1 with `join: all|any` on the target step). Edges into job steps use `input: run` (default) or `input: release` to disarm a persistent job. Commands and queries are named (`inventory.createReceiptDraft`). The runner calls them in-process, as the user who started the run. Hooks only start work when a command succeeds; they are not the step body.

A workflow trigger is either `command:` (start after that command succeeds) or `schedule:` (5-field cron in UTC) with `as:`. A `job` step with `persist: true` repeats on `schedule` until the run finishes or a **release** edge disarms it.

### Snapshots and context

Each run stores a deep snapshot of its workflow definition and the app's domain **revision** at start (`definition_revision` on `kaizengo.workflow_run`). In-flight runs keep following that snapshot when Definitions change on the tip.

Each run keeps a **context**:

- `subjects`: starting record or records for batch triggers (pass `ids` on the trigger command).
- `records`: named refs, including the owning `app.model` subject and per-step command outputs.

Step args may use `$.input`, `$.steps`, and `$.context.records.<key>.id`. A workflow may set `record:` and a step may set `status:` so the runner writes that enum (and the run id) back onto the business record.

### Audiences and notifications

An audience is `role:<permissions role name>`, `user:<id>`, or a `$.input` / `$.context` / `$.steps` path that resolves to a user id. `role:` is looked up on `permissions.role` and `permissions.user_role` in the run's org. Each matched user gets a notification and a mail row.

Notifications include **links** to context records (primary subjects and rows created on command steps) so the shell can open the business form directly. The shell inbox shows only the signed-in user's rows. Notifications and mail live under Home (`homeNotifications`, `homeMails`, …); the shell bell uses `workflowInbox`.

### Human gates

Human gates use `duty` steps (delegated to the Duties app; `dutyKind` defaults to `approval` and also supports `quality_control`, `review`, `query`, `contact`, and `report`) or `hold` steps bound to domain commands (not `workflowApprove` on the run).

Duty requests are gated on lifecycle transitions: a model cannot leave a guarded status while a request is pending or a configured duty targeting that status is not approved. Forms for models targeted by a duty step in the same app get an auto-injected **Duties** pane beside History (approval cards with approve/reject actions); apps may also declare an explicit `kind: duties` component, and generic record pages show the pane whenever the duties app is loaded. See [Duties app](../apps/duties.md).

### Spec actions

Spec screens may declare **`actions:`** on a collection or form component: each action names a CQRS `command`, optional `args`, `domain` (visibility on the current row), and `variant: danger`. Commands bound to a model lifecycle transition automatically inherit the transition's `from` states in that domain; action metadata also carries server-resolved `canExecute` so unauthorized buttons are hidden.

`KCollection` renders actions in the table actions column; `KForm` renders them in the shell page title header (save stays in the form footer when the form is editable). They run the command and refresh sibling collections on success.

### Automation surface and samples

The Automation app (`apps/automation`, route `/app/automation`) provides the workflow Definitions/Runs and Jobs Definitions/Runs screens, the shell command `workflow`, and inbox helpers. See [Automation app](../apps/automation.md) for GraphQL fields and the React Flow editor.

Shipped production workflows:

- **`procure`**: `requisitionApproval` and `purchaseOrderApproval`, triggered by `submitRequisition` and `submitPurchaseOrder`; each waits on a `duty` step of kind `approval` and writes the record status back. See [Purchasing app](../apps/procure.md).
- **`billing`**: `vendorBillApproval`, triggered by `submitVendorBill`; waits on a duty approval then calls `billing.postVendorBill`. See [Billing app](../apps/billing.md).
- **`maintenance`**: `workOrderApproval`, triggered by `submitWorkOrder`; waits on a duty approval. A daily job creates PM work orders from due PM/EM cycles. See [Maintenance app](../apps/maintenance.md).
- **`workforce`**: `leaveApproval`, triggered by `submitLeave`; waits on a duty approval. A daily job refreshes certification and document expiry statuses. See [Workforce app](../apps/workforce.md).

Scheduled jobs also include `workforce.certificationExpiry` (certification status refresh). The duty workflows address `role:admin`, which is a permissions role name, not the seeded `admin` role.

## Jobs

The scheduler is `internal/platform/job`, opened for each database next to the workflow runner. Definitions are `jobs:` on the owning app.

A job has one action: `command`, `query`, `workflow` (start that workflow), or `notify` (`to` and `message`, written to the workflow inbox). `schedule` is a 5-field cron in UTC; omit it for a background job that runs only when enqueued. `as` is required for `command`, `query`, and `workflow` because a schedule has no signed-in caller. An app that declares `jobs:` or a job step lists `uses: [jobs.engine]`. The Automation app provides `workflow.engine` and `jobs.engine`.

Definitions load an app tip and save with `platformSetJobs`, which replaces only `jobs:`. Runs are a virtual model over `kaizengo.job_run`. A click opens the run in a dialog, with **Run now** on a failed row.

Each tick (about 1s) fires a due time that is at most one minute late. A due time older than that is a missed start: the runner inserts a failed run and does not execute it. `error` is `job failed to start on time, you can run it manually now`. One failed row is stored per missed occurrence, capped at 48, and `next_run_at` moves to the next future time.

**Run now** (`jobRun`) starts a new run as the signed-in user and does not move the schedule. Scheduled work is once per organization. The shell command is `job runs` / `show` / `run <app.name>`.

## Related

- [Automation app](../apps/automation.md) — screens, GraphQL, editor
- [Duties app](../apps/duties.md) — approvals, QC, escalation, lifecycle gates
- [Purchasing app](../apps/procure.md) — end-to-end compiled workflow sample
- [Lifecycles](lifecycles.md) — workflow lifecycle summary
- [Architecture](architecture.md) — engine and platform decisions
- [Extension platform plan](../roadmap/extension-platform.md) — cross-app addon roadmap
