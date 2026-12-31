# Duties app

`apps/duties` is the bundled duty and approval engine (`autoInstall: true`, route `/app/duties`, provides `duties.engine`, uses `workflow.engine`). It turns `duty` workflow steps into persistent requests, routes decisions back to the workflow, escalates overdue requests, and guards model lifecycle transitions.

Workflow definitions and step syntax live in **[Workflows and jobs](../guides/workflows-jobs.md)**. The compiled approval sample is **[Purchasing](procure.md)**.

## Screens

Menus under **Duties**:

| Screen | Route | Purpose |
|---|---|---|
| **Definitions** | `/app/duties` → Definitions | Configure named duty definitions (`duty`) and their trigger rows (`duty_trigger`) |
| **Requests** | `/app/duties` → Requests | Pending/decided requests (`duty_request`) with table/kanban views, grouping by status/target app, and approve/reject actions |

Named duties can be referenced from workflow `duty` steps. A duty step can also define its config inline (name, `dutyKind`, escalation, `onRequest` / `onEscalate` / `onApprove` / `onReject`); named duties are optional.

## Models

| Model | Role |
|---|---|
| `duty` | Named definition: `kind`, `name` (unique), `targetApp`, `targetModel`, `targetStatus`, `statusField` (default `status`), `active`, escalation fields (`escalateAfter`, `repeatEvery`, `maxEscalations`, `escalateTo`, `escalateLevel`), one2many `triggers` |
| `duty_trigger` | Side effects for a named duty: `dutyId`, `event` (`request`/`escalate`/`approve`/`reject`), `action` (`notify`/`workflow`), `to`, `message`, `level`, `sendMail`, `workflow` |
| `duty_request` | One request: `kind`, `name`, `dutyKey`, `dutyId`, `targetApp`, `targetModel`, `targetRecordId`, `targetStatus`, `statusField`, `status` (`pending`/`approved`/`rejected`/`cancelled`), `workflowRunId`, `stepKey`, `requestedBy`, `decidedBy`, `decidedAt`, `comment`, `escalationCount`, `nextEscalationAt`, `lastEscalatedAt`, `config` |

`kind` and `dutyKind` accept `approval`, `quality_control`, `review`, `query`, `contact`, and `report`; `approval` is the default. Trigger levels are `critical`, `warning`, `normal`, and `info`.

## Behavior

- **Opening a step.** A workflow `duty` step creates a pending `duty_request` targeting the owning workflow record and snapshots its resolved config. Request triggers fire immediately. If a trigger fails, the request is cancelled and the step fails with the error.
- **Deciding.** `decideDuty(id, status, comment)` is the single decision path (`status: approved | rejected`). Only `pending` requests can be decided. The decision fires approve/reject triggers, sets decision metadata, and resumes the workflow step synchronously so side-effect failures surface to the caller.
- **Reject cancels siblings.** Rejecting one request cancels other pending requests attached to the same workflow run.
- **Escalation.** A background ticker runs every 15 seconds (minute granularity). Pending requests with `nextEscalationAt` due fire `escalate` triggers and advance `escalationCount` / `nextEscalationAt` according to `afterMinutes`, `repeatMinutes`, and `max`. With no explicit escalate trigger, `escalation.to` is notified.
- **Lifecycle gates.** `OnLifecycleTransition` blocks transitions while a matching request is pending. It also blocks leaving a state guarded by an active named duty targeting that app/model/status until an approved request exists. Rejected, failed, cancelled, and dismissed transitions are never blocked.
- **Duties pane.** Forms for models targeted by a duty step in the same app get an auto-injected **Duties** pane beside History; apps can also declare an explicit `kind: duties` component.
- **Triggers.** `notify` writes inbox/mail rows (optional `sendMail`); `workflow` starts another workflow by `app.workflow` reference with duty context plus optional args.

## GraphQL

```graphql
query { dutiesDuties { id kind name targetApp targetModel targetStatus active escalateAfter repeatEvery maxEscalations } }
query { dutiesDuty(id: "…") { id name triggers { id event action to message level workflow } } }
mutation { dutiesCreateDuty(kind: "approval", name: "Purchase Approval", targetApp: "procure", targetModel: "purchase_request") { id name } }
query { dutiesDutyRequests { id kind name targetApp targetModel targetRecordId status workflowRunId stepKey escalationCount } }
mutation { dutiesDecideDuty(id: "…", status: "approved", comment: "Looks good") { id status decidedBy decidedAt } }
```

CQRS names follow the app prefix: `dutiesDutyTriggers`, `dutiesCreateDutyTrigger`, `dutiesUpdateDuty`, `dutiesDeleteDuty`, etc.

## Permissions and locales

`apps/duties/security.yaml` defines a `member` role for definitions/requests and an `approver` role for viewing requests and deciding. Locales: English and Persian (RTL).

## Related

- [Workflows and jobs](../guides/workflows-jobs.md)
- [Automation app](automation.md)
- [Purchasing app](procure.md)
- [Lifecycles](../guides/lifecycles.md)
- [Apps catalog](index.md)
