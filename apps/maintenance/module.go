package maintenance

import (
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
		Version:    "0.1.0",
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
	assetID := str(wo["assetId"])
	asset, err := c.Models.Get(ictx, c.OrgID, "asset", assetID)
	if err == nil {
		if _, err := c.Models.Update(ictx, c.OrgID, "asset", assetID, map[string]any{"status": "operating"}); err != nil {
			return nil, err
		}
	}
	wo, err = c.Models.Update(ictx, c.OrgID, "work_order", id, map[string]any{
		"laborCost":         roundMoney(laborCost),
		"partsCost":         roundMoney(partsCost),
		"totalCost":         roundMoney(laborCost + partsCost),
		"completedAt":       time.Now().UTC().Format(time.RFC3339),
		"meterAtCompletion": num(asset["meterValue"]),
	})
	if err != nil {
		return nil, err
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "work_order", id, "status", "completed"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "work_order", id)
}

func handleGenerateDueWorkOrders(c engine.HandlerCtx, args map[string]any) (any, error) {
	ictx := engine.WithInternal(c.Context)
	plans, err := c.Models.List(ictx, c.OrgID, "maintenance_plan")
	if err != nil {
		return nil, err
	}
	created := []string{}
	today := time.Now().UTC().Format("2006-01-02")
	for _, p := range plans {
		if !truthy(p["active"]) {
			continue
		}
		asset, err := c.Models.Get(ictx, c.OrgID, "asset", str(p["assetId"]))
		if err != nil {
			continue
		}
		due := false
		switch str(p["triggerType"]) {
		case "meter":
			nextDue := num(p["nextDueMeter"])
			if nextDue > 0 && num(asset["meterValue"]) >= nextDue {
				due = true
				interval := num(p["intervalMeter"])
				if interval <= 0 {
					interval = 1
				}
				updated, err := c.Models.Update(ictx, c.OrgID, "maintenance_plan", str(p["id"]), map[string]any{
					"lastServiceMeter": num(asset["meterValue"]),
					"nextDueMeter":     roundQty(num(asset["meterValue"]) + interval),
				})
				if err == nil {
					p = updated
				}
			}
		default:
			nextDue := dateOnly(p["nextDueDate"])
			if nextDue != "" && nextDue <= today {
				due = true
				days := int(num(p["intervalDays"]))
				if days <= 0 {
					days = 30
				}
				if t, err := time.Parse("2006-01-02", nextDue); err == nil {
					updated, err := c.Models.Update(ictx, c.OrgID, "maintenance_plan", str(p["id"]), map[string]any{
						"lastServiceDate": today,
						"nextDueDate":     t.AddDate(0, 0, days).Format("2006-01-02"),
					})
					if err == nil {
						p = updated
					}
				}
			}
		}
		if !due {
			continue
		}
		wo, err := c.Models.Create(ictx, c.OrgID, c.UserID, "work_order", map[string]any{
			"title":       str(p["name"]),
			"assetId":     str(p["assetId"]),
			"type":        "preventive",
			"priority":    "medium",
			"planId":      str(p["id"]),
			"description": "Generated from preventive maintenance plan " + str(p["code"]),
		})
		if err != nil {
			return nil, err
		}
		created = append(created, str(wo["code"]))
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
