package inventory

import (
	"context"
	"fmt"
	"math"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

var stockMu sync.Mutex

func init() {
	engine.RegisterCommandHandler("inventory", "transferStock", handleTransferStock)
	engine.RegisterCommandHandler("inventory", "issueStock", handleIssueStock)
	engine.RegisterCommandHandler("inventory", "confirmStockCount", handleConfirmStockCount)
	module.Register(engine.New(engine.Options{
		AppName:    "inventory",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}

// MovementRequest is one stock ledger posting. Direction is "in" or "out".
type MovementRequest struct {
	ItemID      string
	WarehouseID string
	Direction   string
	Quantity    float64
	UnitCost    float64
	RefType     string
	RefID       string
	RefCode     string
	Note        string
	LotCode     string
	SerialNo    string
	OccurredAt  string
}

// PostMovement writes an immutable stock move and updates the item/warehouse
// balance. It is the single posting path used by receipts, issues, transfers,
// stock counts and other apps.
func PostMovement(ctx context.Context, models *engine.ModelRegistry, orgID, userID string, req MovementRequest) (engine.Record, float64, error) {
	if models == nil {
		return nil, 0, fmt.Errorf("model registry not initialized")
	}
	if strings.TrimSpace(req.ItemID) == "" || strings.TrimSpace(req.WarehouseID) == "" {
		return nil, 0, fmt.Errorf("item and warehouse are required")
	}
	if req.Direction != "in" && req.Direction != "out" {
		return nil, 0, fmt.Errorf("direction must be in or out")
	}
	if req.Quantity <= 0 {
		return nil, 0, fmt.Errorf("quantity must be greater than zero")
	}
	internal := engine.WithInternal(ctx)

	stockMu.Lock()
	defer stockMu.Unlock()

	item, err := models.Get(internal, orgID, "item", req.ItemID)
	if err != nil {
		return nil, 0, fmt.Errorf("item not found: %w", err)
	}
	if _, err := models.Get(internal, orgID, "warehouse", req.WarehouseID); err != nil {
		return nil, 0, fmt.Errorf("warehouse not found: %w", err)
	}

	balances, err := models.List(internal, orgID, "stock_balance")
	if err != nil {
		return nil, 0, err
	}
	var balance engine.Record
	for _, b := range balances {
		if str(b["itemId"]) == req.ItemID && str(b["warehouseId"]) == req.WarehouseID {
			balance = b
			break
		}
	}
	curQty, curAvg, curVal := 0.0, 0.0, 0.0
	balanceID := ""
	if balance != nil {
		balanceID = str(balance["id"])
		curQty = num(balance["quantity"])
		curAvg = num(balance["averageCost"])
		curVal = num(balance["value"])
	}

	var unitCost, newQty, newAvg, newVal float64
	if req.Direction == "out" {
		if curQty+1e-9 < req.Quantity {
			return nil, 0, fmt.Errorf("insufficient stock for %s in warehouse: on hand %.4f, requested %.4f", str(item["name"]), curQty, req.Quantity)
		}
		unitCost = curAvg
		if unitCost == 0 {
			unitCost = req.UnitCost
		}
		newQty = roundQty(curQty - req.Quantity)
		if newQty < 1e-9 {
			newQty = 0
		}
		newAvg = curAvg
		newVal = roundMoney(newQty * newAvg)
	} else {
		unitCost = req.UnitCost
		if unitCost <= 0 {
			if curAvg > 0 {
				unitCost = curAvg
			} else {
				unitCost = num(item["standardCost"])
			}
		}
		newQty = roundQty(curQty + req.Quantity)
		newVal = roundMoney(curVal + req.Quantity*unitCost)
		if newQty > 0 {
			newAvg = roundMoney(newVal / newQty)
		} else {
			newAvg = unitCost
		}
	}

	moveFields := map[string]any{
		"itemId":      req.ItemID,
		"warehouseId": req.WarehouseID,
		"direction":   req.Direction,
		"quantity":    roundQty(req.Quantity),
		"unitCost":    roundMoney(unitCost),
		"value":       roundMoney(req.Quantity * unitCost),
		"refType":     defaultStr(req.RefType, "adjustment"),
		"refId":       req.RefID,
		"refCode":     req.RefCode,
		"note":        req.Note,
		"lotCode":     req.LotCode,
		"serialNo":    req.SerialNo,
	}
	if strings.TrimSpace(req.OccurredAt) != "" {
		moveFields["occurredAt"] = req.OccurredAt
	} else {
		moveFields["occurredAt"] = time.Now().UTC().Format(time.RFC3339)
	}
	move, err := models.Create(internal, orgID, userID, "stock_move", moveFields)
	if err != nil {
		return nil, 0, err
	}

	balFields := map[string]any{
		"itemId":      req.ItemID,
		"warehouseId": req.WarehouseID,
		"quantity":    newQty,
		"averageCost": newAvg,
		"value":       newVal,
	}
	if balanceID == "" {
		if _, err := models.Create(internal, orgID, userID, "stock_balance", balFields); err != nil {
			return nil, 0, err
		}
	} else {
		if _, err := models.Update(internal, orgID, "stock_balance", balanceID, balFields); err != nil {
			return nil, 0, err
		}
	}
	return move, unitCost, nil
}

func handleTransferStock(c engine.HandlerCtx, args map[string]any) (any, error) {
	itemID := str(args["itemId"])
	from := str(args["warehouseId"])
	to := str(args["toWarehouseId"])
	qty := num(args["quantity"])
	if itemID == "" || from == "" || to == "" {
		return nil, fmt.Errorf("itemId, warehouseId and toWarehouseId are required")
	}
	if from == to {
		return nil, fmt.Errorf("source and destination warehouses must differ")
	}
	outMove, cost, err := PostMovement(c.Context, c.Models, c.OrgID, c.UserID, MovementRequest{
		ItemID: itemID, WarehouseID: from, Direction: "out", Quantity: qty,
		RefType: "transfer", Note: str(args["note"]),
	})
	if err != nil {
		return nil, err
	}
	inMove, _, err := PostMovement(c.Context, c.Models, c.OrgID, c.UserID, MovementRequest{
		ItemID: itemID, WarehouseID: to, Direction: "in", Quantity: qty, UnitCost: cost,
		RefType: "transfer", RefID: str(outMove["id"]), Note: str(args["note"]),
	})
	if err != nil {
		// compensate the outbound move so a failed transfer does not lose stock
		_, _, _ = PostMovement(c.Context, c.Models, c.OrgID, c.UserID, MovementRequest{
			ItemID: itemID, WarehouseID: from, Direction: "in", Quantity: qty, UnitCost: cost,
			RefType: "transfer", RefID: str(outMove["id"]), Note: "transfer reversal",
		})
		return nil, err
	}
	return inMove, nil
}

func handleIssueStock(c engine.HandlerCtx, args map[string]any) (any, error) {
	move, _, err := PostMovement(c.Context, c.Models, c.OrgID, c.UserID, MovementRequest{
		ItemID:      str(args["itemId"]),
		WarehouseID: str(args["warehouseId"]),
		Direction:   "out",
		Quantity:    num(args["quantity"]),
		RefType:     defaultStr(str(args["refType"]), "issue"),
		RefID:       str(args["refId"]),
		RefCode:     str(args["refCode"]),
		Note:        str(args["note"]),
	})
	if err != nil {
		return nil, err
	}
	return move, nil
}

func handleConfirmStockCount(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	internal := engine.WithInternal(c.Context)
	count, err := c.Models.Get(internal, c.OrgID, "stock_count", id)
	if err != nil {
		return nil, err
	}
	if str(count["status"]) != "draft" {
		return nil, fmt.Errorf("only draft stock counts can be confirmed")
	}
	warehouseID := str(count["warehouseId"])
	lines, err := c.Models.List(internal, c.OrgID, "stock_count_line")
	if err != nil {
		return nil, err
	}
	for _, line := range lines {
		if str(line["countId"]) != id {
			continue
		}
		itemID := str(line["itemId"])
		onHand := onHandQty(internal, c, itemID, warehouseID)
		if _, err := c.Models.Update(internal, c.OrgID, "stock_count_line", str(line["id"]), map[string]any{
			"systemQty": onHand,
		}); err != nil {
			return nil, err
		}
		diff := num(line["countedQty"]) - onHand
		if math.Abs(diff) < 1e-9 {
			continue
		}
		direction := "in"
		qty := diff
		if diff < 0 {
			direction = "out"
			qty = -diff
		}
		if _, _, err := PostMovement(c.Context, c.Models, c.OrgID, c.UserID, MovementRequest{
			ItemID: itemID, WarehouseID: warehouseID, Direction: direction, Quantity: qty,
			RefType: "stock_count", RefID: id, RefCode: str(count["code"]),
			Note: defaultStr(str(line["note"]), "stock count adjustment"),
		}); err != nil {
			return nil, err
		}
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "stock_count", id, "status", "confirmed"); err != nil {
		return nil, err
	}
	return c.Models.Get(internal, c.OrgID, "stock_count", id)
}

func onHandQty(ctx context.Context, c engine.HandlerCtx, itemID, warehouseID string) float64 {
	balances, err := c.Models.List(ctx, c.OrgID, "stock_balance")
	if err != nil {
		return 0
	}
	for _, b := range balances {
		if str(b["itemId"]) == itemID && str(b["warehouseId"]) == warehouseID {
			return num(b["quantity"])
		}
	}
	return 0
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
	case int32:
		return float64(n)
	default:
		var f float64
		fmt.Sscan(str(v), &f)
		return f
	}
}

func defaultStr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}

func roundQty(v float64) float64   { return math.Round(v*1e6) / 1e6 }
func roundMoney(v float64) float64 { return math.Round(v*1e2) / 1e2 }
