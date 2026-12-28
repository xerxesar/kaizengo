# Task app

`apps/task` is the bundled task and approval engine (`autoInstall: true`, route `/app/task`, provides `task.engine`, uses `workflow.engine`). It turns `task` workflow steps into persistent requests, routes decisions back to the workflow, escalates overdue requests, and guards model lifecycle transitions.

Workflow definitions and step syntax live in **[Workflows and jobs](../guides/workflows-jobs.md)**. The compiled approval sample is **[Purchasing](procure.md)**.

## Screens

Menus under **Tasks**:

| Screen | Route | Purpose |
|---|---|---|
| **Definitions** | `/app/task` → Definitions | Configure named task definitions (`task`) and their trigger rows (`task_trigger`) |
| **Requests** | `/app/task` → Requests | Pending/decided requests (`task_request`) with table/kanban views, grouping by status/target app, and approve/reject actions |

Named tasks can be referenced from workflow `task` steps. A task step can also define its config inline (name, `taskKind`, escalation, `onRequest` / `onEscalate` / `onApprove` / `onReject`); named tasks are optional.

## Models

| Model | Role |
|---|---|
| `task` | Named definition: `kind`, `name` (unique), `targetApp`, `targetModel`, `targetStatus`, `statusField` (default `status`), `active`, escalation fields (`escalateAfter`, `repeatEvery`, `maxEscalations`, `escalateTo`, `escalateLevel`), one2many `triggers` |
| `task_trigger` | Side effects for a named task: `taskId`, `event` (`request`/`escalate`/`approve`/`reject`), `action` (`notify`/`workflow`), `to`, `message`, `level`, `sendMail`, `workflow` |
| `task_request` | One request: `kind`, `name`, `taskKey`, `taskId`, `targetApp`, `targetModel`, `targetRecordId`, `targetStatus`, `statusField`, `status` (`pending`/`approved`/`rejected`/`cancelled`), `workflowRunId`, `stepKey`, `requestedBy`, `decidedBy`, `decidedAt`, `comment`, `escalationCount`, `nextEscalationAt`, `lastEscalatedAt`, `config` |

`kind` and `taskKind` accept `approval`, `quality_control`, `review`, `query`, `contact`, and `report`; `approval` is the default. Trigger levels are `critical`, `warning`, `normal`, and `info`.

## Behavior

- **Opening a step.** A workflow `task` step creates a pending `task_request` targeting the owning workflow record and snapshots its resolved config. Request triggers fire immediately. If a trigger fails, the request is cancelled and the step fails with the error.
- **Deciding.** `decideTask(id, status, comment)` is the single decision path (`status: approved | rejected`). Only `pending` requests can be decided. The decision fires approve/reject triggers, sets decision metadata, and resumes the workflow step synchronously so side-effect failures surface to the caller.
- **Reject cancels siblings.** Rejecting one request cancels other pending requests attached to the same workflow run.
- **Escalation.** A background ticker runs every 15 seconds (minute granularity). Pending requests with `nextEscalationAt` due fire `escalate` triggers and advance `escalationCount` / `nextEscalationAt` according to `afterMinutes`, `repeatMinutes`, and `max`. With no explicit escalate trigger, `escalation.to` is notified.
- **Lifecycle gates.** `OnLifecycleTransition` blocks transitions while a matching request is pending. It also blocks leaving a state guarded by an active named task targeting that app/model/status until an approved request exists. Rejected, failed, cancelled, and dismissed transitions are never blocked.
- **Task pane.** Forms for models targeted by a task step in the same app get an auto-injected **Tasks** pane beside History; apps can also declare an explicit `kind: tasks` component.
- **Triggers.** `notify` writes inbox/mail rows (optional `sendMail`); `workflow` starts another workflow by `app.workflow` reference with task context plus optional args.

## GraphQL

```graphql
query { taskTasks { id kind name targetApp targetModel targetStatus active escalateAfter repeatEvery maxEscalations } }
query { taskTask(id: "…") { id name triggers { id event action to message level workflow } } }
mutation { taskCreateTask(kind: "approval", name: "Purchase Approval", targetApp: "procure", targetModel: "purchase_request") { id name } }
query { taskTaskRequests { id kind name targetApp targetModel targetRecordId status workflowRunId stepKey escalationCount } }
mutation { taskDecideTask(id: "…", status: "approved", comment: "Looks good") { id status decidedBy decidedAt } }
```

CQRS names follow the app prefix: `taskTaskTriggers`, `taskCreateTaskTrigger`, `taskUpdateTask`, `taskDeleteTask`, etc.

## Permissions and locales

`apps/task/security.yaml` defines a `member` role for definitions/requests and an `approver` role for viewing requests and deciding. Locales: English and Persian (RTL).

## Related

- [Workflows and jobs](../guides/workflows-jobs.md)
- [Automation app](automation.md)
- [Purchasing app](procure.md)
- [Lifecycles](../guides/lifecycles.md)
- [Apps catalog](index.md)
