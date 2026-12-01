package billing

import (
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
)

func init() {
	engine.RegisterCommandHandler("billing", "createInvoiceDraft", createInvoiceDraft)
	module.Register(engine.New(engine.Options{
		AppName:    "billing",
		Version:    "0.1.0",
		AutoSchema: true,
	}))
}

func createInvoiceDraft(c engine.HandlerCtx, args map[string]any) (any, error) {
	return c.Models.Create(engine.WithInternalWrite(c.Context), c.OrgID, c.UserID, "invoice_draft", map[string]any{
		"requestId": args["requestId"],
		"title":     args["title"],
		"amount":    args["amount"],
	})
}
