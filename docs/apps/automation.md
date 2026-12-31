# Automation app

`apps/automation` is the bundled Automation surface (`autoInstall: true`, route `/app/automation`, `depends` on `home`, `identity`, `auth`, `permissions`). It provides the workflow and job engines (`workflow.engine`, `jobs.engine`) and exposes their definitions, runs, and inbox APIs.

Engine semantics live in **[Workflows and jobs](../guides/workflows-jobs.md)**. Human approval/QC steps live in the **[Duties app](duties.md)**; the compiled end-to-end sample lives in **[Purchasing](procure.md)**.

## Screens

Menus under **Automation**:

| Menu | Screen | Purpose |
|---|---|---|
| **Workflows** | **Definitions** | React Flow canvas that loads an app tip, edits `workflows:`, and saves with `platformSetWorkflows` |
| **Workflows** | **Runs** | Workflow runs with status/context links; open a run to inspect steps, notifications, context, or dismiss it |
| **Jobs** | **Definitions** | Job editor; loads an app tip and saves with `platformSetJobs` (replaces only `jobs:`) |
| **Jobs** | **Runs** | Virtual `job_run` occurrences; open a run in a dialog and **Run now** on a failed row |

The **Definitions** canvas uses `@/lib/xyflow` over the vendored `internal/spa/vendor/xyflow` React Flow fork. Connect nodes top→bottom; condition branches use yes/no handles; job nodes use run/release inputs. Node positions live under `flow.layout` (`x`/`y`/`w`/`h`; `r` is clockwise quarter-turns of connection handles; `f` swaps yes/no on a condition). Edge routing uses `offsets` (`[along1, cross, along2]`).

## Models

Automation exposes two virtual models over platform tables:

| Model | Source | Notes |
|---|---|---|
| `automation.run` | `kaizengo.workflow_*` | `app`, `workflow`, `definitionRevision`, `status` (`running`/`waiting`/`failed`/`succeeded`/`dismissed`), `error`, timestamps, step/notification summaries, context links, `canApprove`, `waitingSignal` |
| `automation.job_run` | `kaizengo.job_run` | `app`, `job`, `status` (`running`/`succeeded`/`failed`/`dismissed`), `error`, `scheduledFor`, `manual`, `createdAt` |

## GraphQL

CQRS fields from `app.yaml`:

```graphql
query { automationRuns { id app workflow status error createdAt stepsSummary contextLinks } }
query { automationRun(id: "…") { id status stepsSummary notificationsSummary contextLinks canApprove } }
mutation { automationDismissRun(id: "…") { id status } }
query { automationJobRuns { id app job status error scheduledFor manual } }
query { automationJobRun(id: "…") { id status error } }
mutation { automationDismissJobRun(id: "…") { id status } }
```

Hand-registered helpers in `module.go`:

```graphql
query { workflowNotifications { id runId stepKey kind status message read createdAt links { app model id label } } }
query { workflowInbox { notifications { id message read } mail { id subject read } } }
mutation { workflowMarkRead(kind: "notification", id: "…") }
mutation { workflowMarkAllRead(kind: "notification") }
mutation { workflowApprove(runId: "…", decision: "approve") { id status } } # legacy
mutation { jobRun(app: "procure", name: "nudgePending") { id status error } }
mutation { jobEnqueue(app: "procure", name: "nudgePending") { id status error } }
```

The shell command is `workflow` / `job`.

## Permissions and locales

- Uses the platform permissions/ACL layer (no app-specific `security.yaml`).
- Locales: English and Persian (RTL) under `apps/automation/locale/`.

## Related

- [Workflows and jobs](../guides/workflows-jobs.md) — step/trigger/job semantics
- [Duties app](duties.md) — approvals, escalation, lifecycle gates
- [Purchasing app](procure.md) — compiled workflow sample
- [Lifecycles](../guides/lifecycles.md) — workflow lifecycle summary
- [Apps catalog](index.md)
