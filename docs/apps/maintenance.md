# Maintenance app

`apps/maintenance` (`autoInstall: true`, route `/app/maintenance`) manages assets, meters, preventive plans, work orders, spare parts and labour for mobile and fixed plant.

## Menus

**Maintenance** (Work orders, Preventive plans), **Assets** (Assets, Meter readings), **Work details** (Work order tasks, Work order parts, Work order labour).

## Models

| Model | Purpose |
|---|---|
| `asset` | Asset register (`AST/00001`): type (`mobile_plant`, `fixed_plant`, `infrastructure`, `light_vehicle`, `other`), parent asset, site/location, criticality, status, meter unit/value |
| `meter_reading` | Asset reading with `delta` from the previous value |
| `maintenance_plan` | Preventive plan (`PLN/0001`) with `time` (`intervalDays`, `nextDueDate`) or `meter` (`intervalMeter`, `nextDueMeter`) trigger |
| `work_order` | Work order (`WO/00001`) with asset, type, priority, status `draft → requested → approved/rejected → scheduled → in_progress ⇄ on_hold → completed → closed` (`cancelled` before completion) |
| `work_order_task` | Task checklist line (`done`, estimated hours) |
| `work_order_part` | Required item, quantity, `issuedQty`, `unitCost`, computed `lineCost` |
| `work_order_labor` | Employee labour line (`employeeId` → `workforce.employee`), hours, rate, computed `cost` |

## Workflows, jobs and Go handlers

- **`workOrderApproval`** (`apps/maintenance/app-workflows.yaml`): triggered by `submitWorkOrder`, waits on the **Work Order Approval** duty and writes `approved`/`rejected`.
- Job **`preventiveWorkOrders`** (daily `0 6 * * *`, as `role:admin`) calls `generateDueWorkOrders`: creates draft preventive work orders for active time- or meter-due plans and advances each plan's next due date/meter.
- `recordMeterReading(assetId, value, readingAt?, note?)` rejects rollback and updates the asset's current meter.
- `issueWorkOrderParts(workOrderId, warehouseId)` posts stock issues through [Inventory](inventory.md) via `inventory.PostMovement`, records issued quantities/cost, and updates `partsCost`/`totalCost`.
- `completeWorkOrder(id)` (from `in_progress`) rolls up labour and parts cost, stores completion time and meter reading, sets the asset back to `operating`, and moves the work order to `completed`.

```graphql
mutation { maintenanceCreateAsset(name: "Haul truck 01", assetType: "mobile_plant", meterUnit: "hours") { id code } }
mutation { maintenanceRecordMeterReading(assetId: "…", value: 12500) { id delta value } }
mutation { maintenanceSubmitWorkOrder(id: "…") { id status workflowRunId } }
mutation { maintenanceIssueWorkOrderParts(workOrderId: "…", warehouseId: "…") { id partsCost totalCost } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Inventory app](inventory.md) — spare parts and issues
- [Workforce app](workforce.md) — employee labour lines and certifications
- [Purchasing app](procure.md) — spare parts procurement
- [Apps catalog](index.md)
