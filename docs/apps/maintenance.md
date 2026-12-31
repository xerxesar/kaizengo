# Maintenance app

`apps/maintenance` (`autoInstall: true`, route `/app/maintenance`) runs fleet and asset maintenance for mobile and fixed plant: fleets, asset hierarchy, meters, reusable PM/EM cycles, work orders, maintenance history records, spare parts and labour.

## Menus and pages

| Menu | Pages / lists |
|---|---|
| **Maintenance** | **Work orders** (action list + full form with Tasks, Parts, Labour and Records tabs), **PM/EM cycles** (list + form with cycle task checklist), **Maintenance records** (list + form) |
| **Assets & fleets** | **Fleets** (list + form with Units and Cycles tabs), **Assets** (list + form with PM/EM cycles, Work orders and Meter readings tabs), **Meter readings** |
| **Work details** | Cycle tasks, Work order tasks, Work order parts, Work order labour |

## Models

| Model | Purpose |
|---|---|
| `fleet` | Fleet (`FLT/001`) with site, supervisor, cost centre and one2many `units` (assets) and `cycles` |
| `asset` | Asset register (`AST/00001`): type, `fleetId`, parent asset, registration/engine/chassis numbers, class, acquisition and warranty dates, operator (`workforce.employee`), criticality, status, meter unit/value, `cycles`, `workOrders` |
| `meter_reading` | Meter reading with `delta` from previous value; `recordMeterReading` rejects rollback and updates asset meter |
| `maintenance_cycle` | Reusable PM/EM cycle (`CYC/0001`): `maintenanceType` (`PM`, `EM`, `predictive`, `inspection`, `overhaul`), applies to an asset or whole fleet, `triggerType` (`time` or `meter`), intervals, warning days, last/next service date and meter, priority, estimated hours, task checklist |
| `maintenance_cycle_task` | Task template line on a cycle (description, trade, sequence, estimated hours) |
| `work_order` | Work order (`WO/00001`) with asset, fleet, cycle, type (same PM/EM values), priority, status `draft → requested → approved/rejected → scheduled → in_progress ⇄ on_hold → completed → closed` (`cancelled` before completion), failure analysis (`failureCode`, `rootCause`, `failureNotes`), downtime and cost rollups |
| `work_order_task` / `work_order_part` / `work_order_labor` | Task checklist, items issued from stock, employee labour lines with computed costs |
| `maintenance_record` | Immutable service history (`MR/00001`) written on work-order completion: asset, fleet, work order, cycle, maintenance type, meter, downtime, labour/parts/total cost, technician, findings, actions |

## Workflows, jobs and Go handlers

- **`workOrderApproval`** (`apps/maintenance/app-workflows.yaml`): triggered by `submitWorkOrder`; waits on the **Work Order Approval** duty and writes `approved`/`rejected`.
- Job **`preventiveWorkOrders`** (daily `0 6 * * *`, as `role:admin`) calls `generateDueWorkOrders`: walks active PM/EM cycles, creates draft work orders (and copies cycle tasks into work-order tasks) when a time cycle is due or an asset meter crosses `nextDueMeter`, advances the cycle's next due date/meter, and expands fleet cycles to every active unit in the fleet.
- `completeWorkOrder(id)` (from `in_progress`) rolls up labour and parts cost, stores completion time/meter, sets the asset back to `operating`, advances the linked cycle, writes a `maintenance_record`, and moves the work order to `completed`.
- `issueWorkOrderParts(workOrderId, warehouseId)` issues parts through [Inventory](inventory.md) via `inventory.PostMovement` and updates cost fields.
- `recordMeterReading(assetId, value, readingAt?, note?)` records usage and updates the asset.

```graphql
mutation { maintenanceCreateFleet(name: "Haul fleet north", site: "North pit", supervisor: "J. Smith") { id code } }
mutation { maintenanceCreateMaintenanceCycle(name: "250 h service", assetId: "…", maintenanceType: "PM", triggerType: "meter", intervalMeter: 250) { id code } }
mutation { maintenanceSubmitWorkOrder(id: "…") { id status workflowRunId } }
mutation { maintenanceIssueWorkOrderParts(workOrderId: "…", warehouseId: "…") { id partsCost totalCost } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Inventory app](inventory.md) — spare parts and issues
- [Workforce app](workforce.md) — operators, labour lines and certifications
- [Purchasing app](procure.md) — spare parts procurement
- [Apps catalog](index.md)
