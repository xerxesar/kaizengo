# Billing app

`apps/billing` (`autoInstall: true`, route `/app/billing`) is the purchase-side payables app: vendor bills, three-way matching against purchase orders and receipts, duty-approved posting, and vendor payments.

## Menus

**Payables**: Vendor bills, Vendor payments, Bill lines.

## Models

| Model | Purpose |
|---|---|
| `vendor_bill` / `vendor_bill_line` | Bill (`BILL/00001`) with vendor, optional `orderId`, vendor invoice number/dates, currency, `subtotal`, `taxAmount`, `total`, `matchStatus` (`unmatched`, `matched`, `exception`) and `status`: `draft → submitted → posted → paid` (`rejected`, `cancelled`); lines reference `orderLineId`/`itemId` with `quantity`, `unitPrice`, computed `lineTotal` |
| `vendor_payment` | Payment (`PAY/00001`) against a bill: vendor, bill, amount, method (`bank_transfer`, `cash`, `credit_note`, `offset`), reference, paidAt |

## Matching and approval

- `submitVendorBill(id)` recalculates line totals from bill lines, then:
  - compares each line to the order line: quantity must fit `receivedQty − billedQty` and price must be within max(0.01, 1% of order price); any missing/foreign order line or variance sets `matchStatus: exception`;
  - sets `matched` when every line agrees, `unmatched` when the bill has no purchase order;
  - sets status `submitted` and starts workflow **`vendorBillApproval`**.
- `vendorBillApproval` (in `apps/billing/app-workflows.yaml`) opens the **Vendor Bill Approval** duty (escalates after 120 minutes, repeats every 360 minutes, max 5, notifies `role:admin`), then calls `billing.postVendorBill`; rejection moves the bill to `rejected`.
- `postVendorBill(id)` requires `submitted`, updates PO line `billedQty`, and moves the bill to `posted`.
- `createVendorPayment(vendorId, billId, amount, method?, reference?, note?)` validates vendor match and outstanding balance; when payments cover the total, the bill becomes `paid`.

```graphql
query { billingVendorBills { id code vendorId status total matchStatus } }
mutation { billingSubmitVendorBill(id: "…") { id status matchStatus workflowRunId } }
mutation { billingCreateVendorPayment(vendorId: "…", billId: "…", amount: 120) { id code amount } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Purchasing app](procure.md) — POs and goods receipts that bills match against
- [Inventory app](inventory.md)
- [Apps catalog](index.md)
