package procure

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"kaizengo/apps/inventory"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("procure", "convertRequisitionToOrder", handleConvertRequisitionToOrder)
	engine.RegisterCommandHandler("procure", "postGoodsReceipt", handlePostGoodsReceipt)
	module.Register(engine.New(engine.Options{
		AppName:    "procure",
		Version:    "0.3.0",
		AutoSchema: true,
	}))
}

func handleConvertRequisitionToOrder(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["requisitionId"])
	vendorID := str(args["vendorId"])
	if id == "" || vendorID == "" {
		return nil, fmt.Errorf("requisitionId and vendorId are required")
	}
	ictx := engine.WithInternal(c.Context)
	req, err := c.Models.Get(ictx, c.OrgID, "purchase_requisition", id)
	if err != nil {
		return nil, err
	}
	if str(req["status"]) != "approved" {
		return nil, fmt.Errorf("only approved requisitions can be converted to a purchase order")
	}
	if _, err := c.Models.Get(ictx, c.OrgID, "vendor", vendorID); err != nil {
		return nil, fmt.Errorf("vendor not found: %w", err)
	}
	reqLines, err := c.Models.List(ictx, c.OrgID, "purchase_requisition_line")
	if err != nil {
		return nil, err
	}
	var lines []engine.Record
	for _, l := range reqLines {
		if str(l["requisitionId"]) == id {
			lines = append(lines, l)
		}
	}
	if len(lines) == 0 {
		return nil, fmt.Errorf("requisition has no lines")
	}
	warehouseID := str(req["warehouseId"])
	orderFields := map[string]any{
		"vendorId":      vendorID,
		"requisitionId": id,
		"warehouseId":   warehouseID,
		"currency":      "USD",
		"notes":         str(req["notes"]),
	}
	if _, err := c.Models.Get(ictx, c.OrgID, "warehouse", warehouseID); err != nil {
		return nil, fmt.Errorf("requisition must reference a valid delivery warehouse before conversion")
	}
	order, err := c.Models.Create(ictx, c.OrgID, c.UserID, "purchase_order", orderFields)
	if err != nil {
		return nil, err
	}
	subtotal := 0.0
	for _, l := range lines {
		qty := num(l["quantity"])
		price := num(l["unitPrice"])
		subtotal += qty * price
		if _, err := c.Models.Create(ictx, c.OrgID, c.UserID, "purchase_order_line", map[string]any{
			"orderId":     str(order["id"]),
			"itemId":      str(l["itemId"]),
			"description": str(l["description"]),
			"quantity":    qty,
			"unitPrice":   price,
		}); err != nil {
			return nil, err
		}
	}
	subtotal = roundMoney(subtotal)
	order, err = c.Models.Update(ictx, c.OrgID, "purchase_order", str(order["id"]), map[string]any{
		"subtotal": subtotal,
		"total":    subtotal,
	})
	if err != nil {
		return nil, err
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "purchase_requisition", id, "status", "converted"); err != nil {
		return nil, err
	}
	return order, nil
}

func handlePostGoodsReceipt(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	receipt, err := c.Models.Get(ictx, c.OrgID, "goods_receipt", id)
	if err != nil {
		return nil, err
	}
	if str(receipt["status"]) != "draft" {
		return nil, fmt.Errorf("only draft goods receipts can be posted")
	}
	order, err := c.Models.Get(ictx, c.OrgID, "purchase_order", str(receipt["orderId"]))
	if err != nil {
		return nil, err
	}
	orderStatus := str(order["status"])
	if orderStatus != "sent" && orderStatus != "partially_received" {
		return nil, fmt.Errorf("goods can only be received against a sent or partially received purchase order (status is %s)", orderStatus)
	}
	receiptLines, err := c.Models.List(ictx, c.OrgID, "goods_receipt_line")
	if err != nil {
		return nil, err
	}
	type pendingLine struct {
		rl   engine.Record
		line engine.Record
		qty  float64
	}
	var pending []pendingLine
	for _, rl := range receiptLines {
		if str(rl["receiptId"]) != id {
			continue
		}
		qty := num(rl["quantity"]) - num(rl["rejectedQty"])
		if qty < 0 {
			return nil, fmt.Errorf("rejected quantity exceeds received quantity on a receipt line")
		}
		if qty == 0 {
			continue
		}
		line, err := c.Models.Get(ictx, c.OrgID, "purchase_order_line", str(rl["orderLineId"]))
		if err != nil {
			return nil, err
		}
		if str(line["orderId"]) != str(order["id"]) {
			return nil, fmt.Errorf("receipt line references a purchase order line from another order")
		}
		if num(line["receivedQty"])+qty > num(line["quantity"])+1e-9 {
			return nil, fmt.Errorf("receipt quantity exceeds ordered quantity for line %s", str(line["description"]))
		}
		pending = append(pending, pendingLine{rl: rl, line: line, qty: qty})
	}
	if len(pending) == 0 {
		return nil, fmt.Errorf("goods receipt has no quantities to post")
	}
	posted := 0
	for _, item := range pending {
		rl, line, qty := item.rl, item.line, item.qty
		if _, _, err := inventory.PostMovement(c.Context, c.Models, c.OrgID, c.UserID, inventory.MovementRequest{
			ItemID:      str(rl["itemId"]),
			WarehouseID: str(receipt["warehouseId"]),
			Direction:   "in",
			Quantity:    qty,
			UnitCost:    num(line["unitPrice"]),
			RefType:     "receipt",
			RefID:       id,
			RefCode:     str(receipt["code"]),
			Note:        str(rl["note"]),
		}); err != nil {
			return nil, err
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "purchase_order_line", str(line["id"]), map[string]any{
			"receivedQty": roundQty(num(line["receivedQty"]) + qty),
		}); err != nil {
			return nil, err
		}
		posted++
	}
	allReceived := true
	orderLines, err := c.Models.List(ictx, c.OrgID, "purchase_order_line")
	if err != nil {
		return nil, err
	}
	for _, l := range orderLines {
		if str(l["orderId"]) != str(order["id"]) {
			continue
		}
		if num(l["receivedQty"])+1e-9 < num(l["quantity"]) {
			allReceived = false
		}
	}
	if allReceived {
		if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "purchase_order", str(order["id"]), "status", "received"); err != nil {
			return nil, err
		}
	} else if orderStatus == "sent" {
		if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "purchase_order", str(order["id"]), "status", "partially_received"); err != nil {
			return nil, err
		}
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "goods_receipt", id, "status", "posted"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "goods_receipt", id)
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

func roundQty(v float64) float64   { return math.Round(v*1e6) / 1e6 }
func roundMoney(v float64) float64 { return math.Round(v*1e2) / 1e2 }
