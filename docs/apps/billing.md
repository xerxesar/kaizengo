# Billing app

`apps/billing` (`autoInstall: true`, route `/app/billing`) stores draft purchase invoices created by the purchasing approval workflow.

## Screen

| Screen | Route | Purpose |
|---|---|---|
| **Invoice drafts** | `/app/billing` | Read-only list of `invoice_draft` rows with title, request id, and amount |

## Model and command

| Model | Fields |
|---|---|
| `invoice_draft` | `requestId`, `title`, `amount` |

`createInvoiceDraft(requestId, title, amount)` creates an `invoice_draft`. It is called by the `draftInvoice` step in [Purchasing](procure.md) after the approval task and receipt draft succeed.

```graphql
query { billingInvoiceDrafts { id requestId title amount } }
mutation { billingCreateInvoiceDraft(requestId: "…", title: "Drill bits", amount: 120) { id title amount } }
```

## Permissions and locales

Uses the platform permissions/ACL layer (no app-specific `security.yaml`). Locales: English and Persian (RTL).

## Related

- [Purchasing app](procure.md) — workflow that calls `createInvoiceDraft`
- [Inventory app](inventory.md)
- [Apps catalog](index.md)
