package inventory

import (
	"fmt"

	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
)

func init() {
	engine.RegisterCommandHandler("inventory", "createReceiptDraft", createReceiptDraft)
	module.Register(engine.New(engine.Options{
		AppName:    "inventory",
		Version:    "0.1.0",
		AutoSchema: true,
	}))
}

func createReceiptDraft(c engine.HandlerCtx, args map[string]any) (any, error) {
	if args["fail"] == true {
		return nil, fmt.Errorf("receipt draft refused")
	}
	return c.Models.Create(engine.WithInternalWrite(c.Context), c.OrgID, c.UserID, "receipt_draft", map[string]any{
		"requestId": args["requestId"],
		"title":     args["title"],
	})
}
