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

The runner is `internal/platform/workflow`. Run, step, notification, and mail rows are in the `kaizengo` schema. Each step is `pending`, `leased`, `waiting`, `succeeded`, or `failed`. A failure is stored, the requester and `role:manager` are told, and later steps stay pending.

Definitions are `workflows:` on the app that owns the process. A step is one of `notify` (tell an audience and continue), `hold` (pause until an assignee releases it), `command`, `query`, `condition` (compare a field to a value and follow yes/no edges), or `job` (run a background or scheduled job). Without `flow.edges`, steps run in list order; with a graph, the runner follows `flow.edges` (1→many fan-out, many→1 with `join: all|any` on the target step). A hold with `signal: approval` continues on approved and fails on rejected. A hold with `signal: resume` only continues. Commands and queries are named (`inventory.createReceiptDraft`). The runner calls them in-process, as the user who started the run. Hooks only start work when a command succeeds; they are not the step body.

An audience is `role:<permissions role name>`, `user:<id>`, or a `$.input` / `$.steps` path that resolves to a user id. `role:` is looked up on `permissions.role` and `permissions.user_role` in the run's org. Each matched user gets a notification and a mail row. The shell inbox shows only the signed-in user's rows. Approval is accepted only from those users. A step may set `status:` and the workflow may set `record:` so the runner writes that enum (and the run id) back onto the business record.

`apps/workflow` exposes `workflowRuns`, `workflowRun`, `workflowNotifications`, `workflowInbox`, `workflowMarkRead`, `workflowMarkAllRead`, and `workflowApprove`. The shell command is `workflow`. Runs are the **Runs** screen: the list opens a run in a dialog, and an assignee approves or resumes from that dialog. The bell in the shell bar and the Home collections open that notification or mail in a dialog. Home also shows dismissible help banners. **Notifications** and **Mail** are Core menu screens: a list that opens the item in a dialog, with **Mark all read** on the list. The models are virtual and list the signed-in user's rows. The **Editor** screen is a React Flow canvas: it loads an app's tip, edits `workflows:`, and saves with `platformSetWorkflows`, which replaces only that section on the current tip. Success and failure show in the editor header. Drag step types from the palette, connect nodes by handle, and add condition branches (yes/no). Layout is stored under `flow.layout`. A trigger is either `command:` (start after that command succeeds) or `schedule:` (5-field cron, UTC) with `as:` (`user:<id>` or `role:<name>`). A schedule trigger is a job: each on-time fire starts the workflow with an empty input. The canvas palette includes a **Job** node. `persist: true` leaves that step waiting and repeats on the schedule until `signal: approval` or `signal: resume`. Without `persist`, the step waits for that one run.

The compiled samples are `procure` (request list, status stepper, and approve/reject on the open request, plus `nudgePending` and `approvalReminder`), `inventory` (receipt drafts), and `billing` (invoice drafts). Pass `failReceipt: true` on submit to leave the run failed on the receipt step with no invoice. The purchase sample addresses `role:manager`, which is a permissions role name, not the seeded `admin` role.

## Jobs

The scheduler is `internal/platform/job`, opened for each database next to the workflow runner. Definitions are `jobs:` on the owning app. A job has one action: `command`, `query`, `workflow` (start that workflow), or `notify` (`to` and `message`, written to the workflow inbox). `schedule` is a 5-field cron in UTC; omit it for a background job that runs only when enqueued. `as` is required for `command`, `query`, and `workflow` because a schedule has no signed-in caller. An app that declares `jobs:` or a job step lists `uses: [jobs.engine]`. The workflow app provides `workflow.engine` and `jobs.engine`.

The product surface is the Automation app (`apps/workflow`, route `/app/workflow`). Menus are **Workflows** (Runs, Editor) and **Jobs** (Definitions, Runs). Definitions load an app tip and save with `platformSetJobs`, which replaces only `jobs:`. Runs are a virtual model over `kaizengo.job_run`. A click opens the run in a dialog, with **Run now** on a failed row.

Each tick (about 1s) fires a due time that is at most one minute late. A due time older than that is a missed start: the runner inserts a failed run and does not execute it. `error` is `job failed to start on time, you can run it manually now`. One failed row is stored per missed occurrence, capped at 48, and `next_run_at` moves to the next future time. **Run now** (`jobRun`) starts a new run as the signed-in user and does not move the schedule. Scheduled work is once per organization. The shell command is `job runs` / `show` / `run <app.name>`.

The cross-app addon design is a roadmap: [Extension platform plan](extension-platform.md).
