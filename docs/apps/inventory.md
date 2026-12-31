# Inventory app

`apps/inventory` (`autoInstall: true`, route `/app/inventory`) is the stock system of record: item master, warehouses, immutable stock ledger, live balances, transfers, issues and stock counts.

## Screens and menus

Menus are model-backed lists (generated from the models below): **Items**, **Warehouses**, **Stock on hand**, **Stock movements**, **Stock counts** and **Count lines**.

## Models

| Model | Purpose |
|---|---|
| `item` | Item master: `code` (`ITM/00001`), `name`, `kind` (`product`, `consumable`, `spare`, `rotable`, `service`), `category`, `unit`, `tracking` (`none`/`lot`/`serial`), `costingMethod`, `standardCost`, `minQty`, `maxQty`, `reorderQty`, `leadDays`, `active` |
| `warehouse` | Storage site: `code` (`WH/001`), `name`, `site`, `address`, `active` |
| `stock_move` | Append-only ledger: `itemId`, `warehouseId`, `direction` (`in`/`out`), `quantity`, `unitCost`, `value`, `refType`, `refId`, `refCode`, `lotCode`, `serialNo`, `occurredAt` |
| `stock_balance` | Live quantity, weighted-average cost and value per item/warehouse, maintained by posting |
| `stock_count` / `stock_count_line` | Count document (`draft` → `confirmed`/`cancelled`) and counted quantities |
| `warehouse` | Sites that hold stock |

All writes go through commands. `inventory.stock` is the capability contract other apps use.

## Commands

- Master data: `createItem`, `updateItem`, `deleteItem`, `createWarehouse`, `updateWarehouse`, `deleteWarehouse`.
- Counts: `createStockCount`, `updateStockCount`, `deleteStockCount`, `createStockCountLine`, `updateStockCountLine`, `deleteStockCountLine`, plus `confirmStockCount(id)` which snapshots on-hand per line, posts variance moves and confirms the count.
- Movements: `transferStock(itemId, warehouseId, toWarehouseId, quantity, note?)` posts paired out/in moves; `issueStock(itemId, warehouseId, quantity, refType?, refId?, refCode?, note?)` posts an outbound issue.

Posting is a narrow Go handler (`apps/inventory/module.go`): it serializes concurrent postings, rejects insufficient stock, updates the item/warehouse balance with weighted-average cost and writes the immutable `stock_move` in one path. Receipts and work-order issues from [Purchasing](procure.md) and [Maintenance](maintenance.md) call the same `PostMovement` function.

```graphql
query { inventoryItems { id code name kind unit active } }
query { inventoryStockBalances { id itemId warehouseId quantity averageCost value } }
mutation { inventoryCreateItem(name: "Core bit", kind: "spare", unit: "pcs") { id code } }
mutation { inventoryTransferStock(itemId: "…", warehouseId: "…", toWarehouseId: "…", quantity: 5) { id code } }
```

## Permissions and locales

`security.yaml` grants the `member` role app access. Locales: English and Persian (RTL).

## Related

- [Purchasing app](procure.md)
- [Maintenance app](maintenance.md)
- [Apps catalog](index.md)
