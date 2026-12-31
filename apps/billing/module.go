package billing

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("billing", "submitVendorBill", handleSubmitVendorBill)
	engine.RegisterCommandHandler("billing", "postVendorBill", handlePostVendorBill)
	engine.RegisterCommandHandler("billing", "createVendorPayment", handleCreateVendorPayment)
	module.Register(engine.New(engine.Options{
		AppName:    "billing",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}

func handleSubmitVendorBill(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	bill, err := c.Models.Get(ictx, c.OrgID, "vendor_bill", id)
	if err != nil {
		return nil, err
	}
	if str(bill["status"]) != "draft" {
		return nil, fmt.Errorf("only draft vendor bills can be submitted")
	}
	allLines, err := c.Models.List(ictx, c.OrgID, "vendor_bill_line")
	if err != nil {
		return nil, err
	}
	var lines []engine.Record
	for _, l := range allLines {
		if str(l["billId"]) == id {
			lines = append(lines, l)
		}
	}
	if len(lines) == 0 {
		return nil, fmt.Errorf("vendor bill has no lines")
	}

	matchStatus := "unmatched"
	orderID := str(bill["orderId"])
	hasOrder := orderID != ""
	var orderLines map[string]engine.Record
	if hasOrder {
		if _, err := c.Models.Get(ictx, c.OrgID, "purchase_order", orderID); err != nil {
			return nil, fmt.Errorf("purchase order not found: %w", err)
		}
		ols, err := c.Models.List(ictx, c.OrgID, "purchase_order_line")
		if err != nil {
			return nil, err
		}
		orderLines = map[string]engine.Record{}
		for _, ol := range ols {
			if str(ol["orderId"]) == orderID {
				orderLines[str(ol["id"])] = ol
			}
		}
		matchStatus = "matched"
	}

	subtotal := 0.0
	for _, l := range lines {
		qty := num(l["quantity"])
		price := num(l["unitPrice"])
		subtotal += qty * price
		if !hasOrder {
			continue
		}
		olID := str(l["orderLineId"])
		ol, ok := orderLines[olID]
		if olID == "" || !ok {
			matchStatus = "exception"
			continue
		}
		received := num(ol["receivedQty"])
		billed := num(ol["billedQty"])
		if qty > received-billed+1e-6 {
			matchStatus = "exception"
		}
		orderPrice := num(ol["unitPrice"])
		if math.Abs(price-orderPrice) > math.Max(0.01, math.Abs(orderPrice)*0.01) {
			matchStatus = "exception"
		}
	}
	subtotal = roundMoney(subtotal)
	tax := roundMoney(num(bill["taxAmount"]))
	total := roundMoney(subtotal + tax)
	if _, err := c.Models.Update(ictx, c.OrgID, "vendor_bill", id, map[string]any{
		"subtotal":    subtotal,
		"taxAmount":   tax,
		"total":       total,
		"matchStatus": matchStatus,
	}); err != nil {
		return nil, err
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "vendor_bill", id, "status", "submitted"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "vendor_bill", id)
}

func handlePostVendorBill(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	bill, err := c.Models.Get(ictx, c.OrgID, "vendor_bill", id)
	if err != nil {
		return nil, err
	}
	if str(bill["status"]) != "submitted" {
		return nil, fmt.Errorf("vendor bill must be submitted before posting (status is %s)", str(bill["status"]))
	}
	lines, err := c.Models.List(ictx, c.OrgID, "vendor_bill_line")
	if err != nil {
		return nil, err
	}
	for _, l := range lines {
		if str(l["billId"]) != id {
			continue
		}
		olID := str(l["orderLineId"])
		if olID == "" {
			continue
		}
		ol, err := c.Models.Get(ictx, c.OrgID, "purchase_order_line", olID)
		if err != nil {
			return nil, err
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "purchase_order_line", olID, map[string]any{
			"billedQty": roundQty(num(ol["billedQty"]) + num(l["quantity"])),
		}); err != nil {
			return nil, err
		}
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "vendor_bill", id, "status", "posted"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "vendor_bill", id)
}

func handleCreateVendorPayment(c engine.HandlerCtx, args map[string]any) (any, error) {
	billID := str(args["billId"])
	vendorID := str(args["vendorId"])
	amount := roundMoney(num(args["amount"]))
	if billID == "" || vendorID == "" {
		return nil, fmt.Errorf("vendorId and billId are required")
	}
	if amount <= 0 {
		return nil, fmt.Errorf("payment amount must be greater than zero")
	}
	ictx := engine.WithInternal(c.Context)
	bill, err := c.Models.Get(ictx, c.OrgID, "vendor_bill", billID)
	if err != nil {
		return nil, err
	}
	if str(bill["status"]) != "posted" && str(bill["status"]) != "paid" {
		return nil, fmt.Errorf("payments can only be recorded against posted bills (status is %s)", str(bill["status"]))
	}
	if str(bill["vendorId"]) != vendorID {
		return nil, fmt.Errorf("vendor does not match the bill vendor")
	}
	payments, err := c.Models.List(ictx, c.OrgID, "vendor_payment")
	if err != nil {
		return nil, err
	}
	already := 0.0
	for _, p := range payments {
		if str(p["billId"]) == billID {
			already += num(p["amount"])
		}
	}
	remaining := roundMoney(num(bill["total"]) - already)
	if amount > remaining+0.005 {
		return nil, fmt.Errorf("payment %.2f exceeds outstanding balance %.2f", amount, remaining)
	}
	fields := map[string]any{
		"vendorId":  vendorID,
		"billId":    billID,
		"amount":    amount,
		"method":    defaultStr(str(args["method"]), "bank_transfer"),
		"reference": str(args["reference"]),
		"note":      str(args["note"]),
		"paidAt":    time.Now().UTC().Format(time.RFC3339),
	}
	payment, err := c.Models.Create(ictx, c.OrgID, c.UserID, "vendor_payment", fields)
	if err != nil {
		return nil, err
	}
	if roundMoney(already+amount)+0.005 >= roundMoney(num(bill["total"])) {
		if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "vendor_bill", billID, "status", "paid"); err != nil {
			return nil, err
		}
	}
	return payment, nil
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

func roundQty(v float64) float64   { return math.Round(v*1e6) / 1e6 }
func roundMoney(v float64) float64 { return math.Round(v*1e2) / 1e2 }
