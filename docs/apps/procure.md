# Purchasing app

`apps/procure` (UI title **Purchasing**, route `/app/procure`, `autoInstall: true`) models purchase requests and starts the compiled approval workflow that creates inventory receipt drafts and billing invoice drafts. It depends on `home`, `identity`, `auth`, `permissions`, `automation`, `duties`, `inventory`, and `billing`, and uses `workflow.engine`, `jobs.engine`, and `duties.engine`.

## Screens

| Screen | How to reach | Purpose |
|---|---|---|
| **Requests** | `/app/procure` → Requests | Table of purchase requests with status stepper and **Request approval** action |
| **Board** | Requests → Board | Kanban grouped by status with status filters and the same approval action |
| **Request form** | Open a request | Request fields plus **Lines** one2many notebook and linked workflow/invoices |

The workflow definitions live in `apps/procure/app-workflows.yaml`; screens and components live in `app-pages.yaml` / `app-pageComponents.yaml`.

## Models

| Model | Fields |
|---|---|
| `purchase_request` | `code` (`PR/00001`, readonly unique), `title`, `amount`, `failReceipt` (sample failure toggle), `status` (`draft`, `inprogress`, `done`, `rejected`, `failed`), readonly `workflowRunId`, one2many `lines` |
| `purchase_request_line` | `requestId` (cascade), `catalogItemId` (→ `inventory.catalog_item`), `quantity` (default 1), `description` |

Lifecycle transitions:

- `requestApproval`: `draft` → `inprogress` (bound to the CQRS command `requestApproval`).
- `reject`: `inprogress` → `rejected` (system).
- `complete`: `inprogress` → `done` (system).
- `fail`: `draft`/`inprogress` → `failed` (system).

The `Request approval` action is bound to `requestApproval` and shown only while `workflowRunId` is empty.

## Approval workflow

`apps/procure/app-workflows.yaml` defines `purchaseApproval`:

1. Triggered by the `procure.requestApproval` command; record mapping writes `start: inprogress`, `done: done`, `fail: failed`, `reject: rejected`, and stores the run id in `workflowRunId`.
2. `byAmount` condition checks `$.input.amount >= 100` and branches to `notifyHighx` ("High-value purchase request") or `notifyRoutine` ("Routine purchase request"). Both notify `role:admin`.
3. `inventoryQc` is a `duty` step of kind `approval` named **Purchase Approval**. Escalation: after 1 minute, repeat every 1 minute, max 3, notifying `role:manager` (`warning`), with an `onEscalate` trigger that also tells `role:admin` at `critical`.
4. On approval, `draftReceipt` calls `inventory.createReceiptDraft` with `requestId`, `title`, and `failReceipt` → `fail` (join `any`).
5. `draftInvoice` calls `billing.createInvoiceDraft` with `requestId`, `title`, `amount`.
6. `notifyDone` tells `role:admin`: "Receipt and invoice drafted".

If `failReceipt: true`, the receipt step fails and the run is marked failed without reaching the invoice step. Rejecting the duty approval cancels the run and moves the request to `rejected`. `role:admin` here is a permissions role name, not the seeded admin role label.

## GraphQL

```graphql
query { procurePurchaseRequests { id code title amount status workflowRunId } }
query { procurePurchaseRequest(id: "…") { id code title amount status lines { id catalogItemId quantity description } } }
mutation { procureSubmitRequest(title: "Drill bits", amount: 120) { id code status } }
mutation { procureRequestApproval(id: "…", status: "inprogress") { id status workflowRunId } }
mutation { procureCreatePurchaseRequestLine(requestId: "…", catalogItemId: "…", quantity: 2) { id } }
```

CQRS names follow the app prefix (`procurePurchaseRequestLines`, `procureUpdatePurchaseRequest`, etc.).

## Permissions and locales

`apps/procure/security.yaml` defines member access to request screens/commands. Locales: English and Persian (RTL).

## Related

- [Approval workflow engine](../guides/workflows-jobs.md)
- [Duties app](duties.md) — duty steps, escalation, gates
- [Inventory app](inventory.md) — catalog items and receipt drafts
- [Billing app](billing.md) — invoice drafts
- [Automation app](automation.md) — inspect runs and definitions
- [Apps catalog](index.md)
