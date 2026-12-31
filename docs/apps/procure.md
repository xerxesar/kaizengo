# Purchasing app

`apps/procure` (`autoInstall: true`, route `/app/procure`) covers source-to-order and goods receipt: vendors, purchase requisitions with duty approval, purchase orders with duty approval, and goods receipts that post stock into [Inventory](inventory.md).

## Menus

- **Purchasing**: Requisitions, Purchase orders, Goods receipts (model lists with forms).
- **Master data**: Vendors.

## Models

| Model | Purpose |
|---|---|
| `vendor` | Supplier master: `code` (`VEN/0001`), `name`, contact fields, currency, payment terms, `approved`, `active` |
| `purchase_requisition` / `purchase_requisition_line` | Request (`REQ/00001`) with lines (`itemId`, `quantity`, `unitPrice`, computed `lineTotal`), `status`: `draft → submitted → approved → rejected → converted` (`cancelled` from draft/submitted/approved) |
| `purchase_order` / `purchase_order_line` | Order (`PO/00001`) with vendor, delivery warehouse, lines, totals, `receivedQty`, `billedQty`, `status`: `draft → pending_approval → approved/rejected → sent → partially_received/received → closed` (`cancelled` before receipt) |
| `goods_receipt` / `goods_receipt_line` | Receipt (`GRN/00001`) against a PO and warehouse, `status`: `draft → posted` (or `cancelled`); lines carry `orderLineId`, `itemId`, `quantity`, `rejectedQty` |

## Workflows and duties

`apps/procure/app-workflows.yaml` defines two approval workflows:

- **`requisitionApproval`** — triggered by `submitRequisition`; waits on the **Purchase Requisition Approval** duty (`duties.engine`), writes `approved` on completion or `rejected` on rejection.
- **`purchaseOrderApproval`** — triggered by `submitPurchaseOrder`; waits on the **Purchase Order Approval** duty, writes `approved` / `rejected`.

Both duties escalate after 60 minutes, repeat every 240 minutes up to 5 times, and notify `role:admin`.

## Commands

- Master/line CRUD for vendors, requisitions, orders, receipts and lines.
- Transitions: `submitRequisition`, `cancelRequisition`, `submitPurchaseOrder`, `sendPurchaseOrder`, `cancelPurchaseOrder`.
- `convertRequisitionToOrder(requisitionId, vendorId)` — creates a draft PO from an approved requisition, copies lines/totals and marks the requisition `converted`.
- `postGoodsReceipt(id)` — validates the receipt against a `sent`/`partially_received` PO, rejects over-receipt, posts `inventory.PostMovement` per line, increments `receivedQty` and advances PO status to `partially_received`/`received`; receipt becomes `posted`.

```graphql
query { procurePurchaseOrders { id code vendorId status total } }
mutation { procureSubmitPurchaseOrder(id: "…") { id status workflowRunId } }
mutation { procureConvertRequisitionToOrder(requisitionId: "…", vendorId: "…") { id code status } }
mutation { procurePostGoodsReceipt(id: "…") { id code status } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Inventory app](inventory.md) — stock ledger posted by receipts
- [Billing app](billing.md) — vendor bills matched to POs and receipts
- [Workflows and jobs](../guides/workflows-jobs.md)
- [Duties app](duties.md)
