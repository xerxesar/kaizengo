package maintenance

import (
	"context"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"kaizengo/apps/inventory"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("maintenance", "recordMeterReading", handleRecordMeterReading)
	engine.RegisterCommandHandler("maintenance", "completeWorkOrder", handleCompleteWorkOrder)
	engine.RegisterCommandHandler("maintenance", "issueWorkOrderParts", handleIssueWorkOrderParts)
	engine.RegisterCommandHandler("maintenance", "generateDueWorkOrders", handleGenerateDueWorkOrders)
	module.Register(engine.New(engine.Options{
		AppName:    "maintenance",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}

func handleRecordMeterReading(c engine.HandlerCtx, args map[string]any) (any, error) {
	assetID := str(args["assetId"])
	value := num(args["value"])
	if assetID == "" {
		return nil, fmt.Errorf("assetId is required")
	}
	ictx := engine.WithInternal(c.Context)
	asset, err := c.Models.Get(ictx, c.OrgID, "asset", assetID)
	if err != nil {
		return nil, err
	}
	prev := num(asset["meterValue"])
	if value < prev {
		return nil, fmt.Errorf("meter reading %.2f is below current reading %.2f", value, prev)
	}
	readingAt := str(args["readingAt"])
	if readingAt == "" {
		readingAt = time.Now().UTC().Format(time.RFC3339)
	}
	reading, err := c.Models.Create(ictx, c.OrgID, c.UserID, "meter_reading", map[string]any{
		"assetId":    assetID,
		"readingAt":  readingAt,
		"value":      value,
		"delta":      roundQty(value - prev),
		"recordedBy": c.UserID,
		"note":       str(args["note"]),
	})
	if err != nil {
		return nil, err
	}
	if _, err := c.Models.Update(ictx, c.OrgID, "asset", assetID, map[string]any{"meterValue": value}); err != nil {
		return nil, err
	}
	return reading, nil
}

func handleIssueWorkOrderParts(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["workOrderId"])
	warehouseID := str(args["warehouseId"])
	if id == "" || warehouseID == "" {
		return nil, fmt.Errorf("workOrderId and warehouseId are required")
	}
	ictx := engine.WithInternal(c.Context)
	wo, err := c.Models.Get(ictx, c.OrgID, "work_order", id)
	if err != nil {
		return nil, err
	}
	status := str(wo["status"])
	if status != "in_progress" && status != "approved" && status != "scheduled" {
		return nil, fmt.Errorf("parts can only be issued to approved, scheduled or in-progress work orders (status is %s)", status)
	}
	parts, err := c.Models.List(ictx, c.OrgID, "work_order_part")
	if err != nil {
		return nil, err
	}
	partsCost := num(wo["partsCost"])
	issuedAny := false
	for _, p := range parts {
		if str(p["workOrderId"]) != id {
			continue
		}
		remaining := num(p["quantity"]) - num(p["issuedQty"])
		if remaining <= 0 {
			continue
		}
		_, cost, err := inventory.PostMovement(c.Context, c.Models, c.OrgID, c.UserID, inventory.MovementRequest{
			ItemID:      str(p["itemId"]),
			WarehouseID: warehouseID,
			Direction:   "out",
			Quantity:    remaining,
			RefType:     "work_order",
			RefID:       id,
			RefCode:     str(wo["code"]),
			Note:        str(p["note"]),
		})
		if err != nil {
			return nil, err
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "work_order_part", str(p["id"]), map[string]any{
			"issuedQty": roundQty(num(p["issuedQty"]) + remaining),
			"unitCost":  roundMoney(cost),
		}); err != nil {
			return nil, err
		}
		partsCost += remaining * cost
		issuedAny = true
	}
	if !issuedAny {
		return nil, fmt.Errorf("work order has no parts left to issue")
	}
	wo, err = c.Models.Update(ictx, c.OrgID, "work_order", id, map[string]any{
		"partsCost": roundMoney(partsCost),
		"totalCost": roundMoney(partsCost + num(wo["laborCost"])),
	})
	if err != nil {
		return nil, err
	}
	return wo, nil
}

func handleCompleteWorkOrder(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	wo, err := c.Models.Get(ictx, c.OrgID, "work_order", id)
	if err != nil {
		return nil, err
	}
	if str(wo["status"]) != "in_progress" {
		return nil, fmt.Errorf("only in-progress work orders can be completed (status is %s)", str(wo["status"]))
	}
	labor, err := c.Models.List(ictx, c.OrgID, "work_order_labor")
	if err != nil {
		return nil, err
	}
	laborCost := 0.0
	for _, l := range labor {
		if str(l["workOrderId"]) == id {
			laborCost += num(l["hours"]) * num(l["rate"])
		}
	}
	parts, err := c.Models.List(ictx, c.OrgID, "work_order_part")
	if err != nil {
		return nil, err
	}
	partsCost := 0.0
	for _, p := range parts {
		if str(p["workOrderId"]) == id {
			partsCost += num(p["issuedQty"]) * num(p["unitCost"])
		}
	}
	laborCost = roundMoney(laborCost)
	partsCost = roundMoney(partsCost)
	totalCost := roundMoney(laborCost + partsCost)
	now := time.Now().UTC().Format(time.RFC3339)
	assetID := str(wo["assetId"])
	fleetID := str(wo["fleetId"])
	meterValue := 0.0
	asset, err := c.Models.Get(ictx, c.OrgID, "asset", assetID)
	if err == nil {
		meterValue = num(asset["meterValue"])
		if fleetID == "" {
			fleetID = str(asset["fleetId"])
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "asset", assetID, map[string]any{"status": "operating"}); err != nil {
			return nil, err
		}
	}
	wo, err = c.Models.Update(ictx, c.OrgID, "work_order", id, map[string]any{
		"laborCost":         laborCost,
		"partsCost":         partsCost,
		"totalCost":         totalCost,
		"completedAt":       now,
		"meterAtCompletion": meterValue,
	})
	if err != nil {
		return nil, err
	}
	if _, err := c.Models.Create(ictx, c.OrgID, c.UserID, "maintenance_record", map[string]any{
		"assetId":         assetID,
		"fleetId":         fleetID,
		"workOrderId":     id,
		"cycleId":         str(wo["cycleId"]),
		"maintenanceType": defaultStr(str(wo["type"]), "EM"),
		"recordedAt":      now,
		"meterValue":      meterValue,
		"downtimeHours":   num(wo["downtimeHours"]),
		"laborCost":       laborCost,
		"partsCost":       partsCost,
		"totalCost":       totalCost,
		"technician":      str(wo["assignedTo"]),
		"findings":        str(wo["failureNotes"]),
		"actionsTaken":    str(wo["notes"]),
		"status":          "final",
	}); err != nil {
		return nil, err
	}
	if cycleID := str(wo["cycleId"]); cycleID != "" {
		if err := advanceCycleFromCompletion(c.Context, c, cycleID, meterValue); err != nil {
			return nil, err
		}
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "work_order", id, "status", "completed"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "work_order", id)
}

func advanceCycleFromCompletion(ctx context.Context, c engine.HandlerCtx, cycleID string, meterValue float64) error {
	ictx := engine.WithInternal(ctx)
	cyc, err := c.Models.Get(ictx, c.OrgID, "maintenance_cycle", cycleID)
	if err != nil {
		return err
	}
	today := time.Now().UTC().Format("2006-01-02")
	fields := map[string]any{"lastServiceDate": today}
	if str(cyc["triggerType"]) == "meter" {
		interval := num(cyc["intervalMeter"])
		if interval <= 0 {
			interval = 1
		}
		fields["lastServiceMeter"] = meterValue
		fields["nextDueMeter"] = roundQty(meterValue + interval)
	} else {
		days := int(num(cyc["intervalDays"]))
		if days <= 0 {
			days = 30
		}
		fields["nextDueDate"] = time.Now().UTC().AddDate(0, 0, days).Format("2006-01-02")
	}
	_, err = c.Models.Update(ictx, c.OrgID, "maintenance_cycle", cycleID, fields)
	return err
}

func handleGenerateDueWorkOrders(c engine.HandlerCtx, args map[string]any) (any, error) {
	ictx := engine.WithInternal(c.Context)
	cycles, err := c.Models.List(ictx, c.OrgID, "maintenance_cycle")
	if err != nil {
		return nil, err
	}
	assets, err := c.Models.List(ictx, c.OrgID, "asset")
	if err != nil {
		return nil, err
	}
	today := time.Now().UTC().Format("2006-01-02")
	created := []string{}
	for _, cyc := range cycles {
		if !truthy(cyc["active"]) {
			continue
		}
		var dueAssetIDs []string
		if str(cyc["triggerType"]) == "meter" {
			assetID := str(cyc["assetId"])
			if assetID == "" {
				continue
			}
			for _, a := range assets {
				if str(a["id"]) != assetID || !truthy(a["active"]) {
					continue
				}
				nextDue := num(cyc["nextDueMeter"])
				if nextDue > 0 && num(a["meterValue"]) >= nextDue {
					dueAssetIDs = append(dueAssetIDs, assetID)
					interval := num(cyc["intervalMeter"])
					if interval <= 0 {
						interval = 1
					}
					if _, err := c.Models.Update(ictx, c.OrgID, "maintenance_cycle", str(cyc["id"]), map[string]any{
						"lastServiceMeter": num(a["meterValue"]),
						"nextDueMeter":     roundQty(num(a["meterValue"]) + interval),
					}); err != nil {
						return nil, err
					}
				}
			}
		} else {
			nextDue := dateOnly(cyc["nextDueDate"])
			if nextDue == "" || nextDue > today {
				continue
			}
			assetID := str(cyc["assetId"])
			fleetID := str(cyc["fleetId"])
			for _, a := range assets {
				if !truthy(a["active"]) {
					continue
				}
				if assetID != "" && str(a["id"]) == assetID {
					dueAssetIDs = append(dueAssetIDs, assetID)
				} else if assetID == "" && fleetID != "" && str(a["fleetId"]) == fleetID {
					dueAssetIDs = append(dueAssetIDs, str(a["id"]))
				}
			}
			if len(dueAssetIDs) == 0 {
				continue
			}
			days := int(num(cyc["intervalDays"]))
			if days <= 0 {
				days = 30
			}
			next := today
			if t, err := time.Parse("2006-01-02", nextDue); err == nil {
				next = t.AddDate(0, 0, days).Format("2006-01-02")
			}
			if _, err := c.Models.Update(ictx, c.OrgID, "maintenance_cycle", str(cyc["id"]), map[string]any{
				"lastServiceDate": today,
				"nextDueDate":     next,
			}); err != nil {
				return nil, err
			}
		}
		if len(dueAssetIDs) == 0 {
			continue
		}
		cycleTasks, err := c.Models.List(ictx, c.OrgID, "maintenance_cycle_task")
		if err != nil {
			return nil, err
		}
		for _, assetID := range dueAssetIDs {
			asset, err := c.Models.Get(ictx, c.OrgID, "asset", assetID)
			if err != nil {
				continue
			}
			wo, err := c.Models.Create(ictx, c.OrgID, c.UserID, "work_order", map[string]any{
				"title":       str(cyc["name"]),
				"assetId":     assetID,
				"fleetId":     defaultStr(str(asset["fleetId"]), str(cyc["fleetId"])),
				"cycleId":     str(cyc["id"]),
				"type":        defaultStr(str(cyc["maintenanceType"]), "PM"),
				"priority":    defaultStr(str(cyc["priority"]), "medium"),
				"description": "Generated from maintenance cycle " + str(cyc["code"]),
			})
			if err != nil {
				return nil, err
			}
			for _, ct := range cycleTasks {
				if str(ct["cycleId"]) != str(cyc["id"]) {
					continue
				}
				if _, err := c.Models.Create(ictx, c.OrgID, c.UserID, "work_order_task", map[string]any{
					"workOrderId":    str(wo["id"]),
					"description":    str(ct["description"]),
					"assignedTo":     str(ct["trade"]),
					"estimatedHours": num(ct["estimatedHours"]),
				}); err != nil {
					return nil, err
				}
			}
			created = append(created, str(wo["code"]))
		}
	}
	return fmt.Sprintf("created %d work orders: %s", len(created), strings.Join(created, ", ")), nil
}

func str(v any) string {
	if v == nil {
		return ""
	}
	s := strings.TrimSpace(fmt.Sprint(v))
	if s == "<nil>" {
		return ""
	}
	return s
}

func num(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case float32:
		return float64(n)
	case int:
		return float64(n)
	case int64:
		return float64(n)
	default:
		f, _ := strconv.ParseFloat(str(v), 64)
		return f
	}
}

func defaultStr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}

func truthy(v any) bool {
	switch b := v.(type) {
	case bool:
		return b
	default:
		return strings.EqualFold(str(v), "true")
	}
}

func dateOnly(v any) string {
	if t, ok := v.(time.Time); ok && !t.IsZero() {
		return t.Format("2006-01-02")
	}
	s := str(v)
	if len(s) >= 10 {
		return s[:10]
	}
	return s
}

func roundQty(v float64) float64   { return math.Round(v*1e6) / 1e6 }
func roundMoney(v float64) float64 { return math.Round(v*1e2) / 1e2 }
