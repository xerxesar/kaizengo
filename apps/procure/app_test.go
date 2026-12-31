package procure

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestPurchaseWorkflowSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Workflows) != 2 {
		t.Fatalf("workflows %+v", spec.Workflows)
	}
	byName := map[string]appspec.WorkflowSpec{}
	for _, w := range spec.Workflows {
		byName[w.Name] = w
	}
	req, ok := byName["requisitionApproval"]
	if !ok || req.TriggerRef("procure") != "procure.submitRequisition" || req.Record.Model != "purchase_requisition" {
		t.Fatalf("requisition workflow %+v", req)
	}
	po, ok := byName["purchaseOrderApproval"]
	if !ok || po.TriggerRef("procure") != "procure.submitPurchaseOrder" || po.Record.Model != "purchase_order" || po.Record.Start != "pending_approval" || po.Record.Done != "approved" {
		t.Fatalf("purchase order workflow %+v", po)
	}
	if len(req.Steps) != 1 || req.Steps[0].Kind() != appspec.StepDuty || req.Steps[0].Name != "Purchase Requisition Approval" {
		t.Fatalf("requisition steps %+v", req.Steps)
	}
	if len(po.Steps) != 1 || po.Steps[0].Kind() != appspec.StepDuty || po.Steps[0].Name != "Purchase Order Approval" {
		t.Fatalf("purchase order steps %+v", po.Steps)
	}
	models := map[string]bool{}
	for _, m := range spec.Models {
		models[m.Name] = true
	}
	for _, want := range []string{"vendor", "purchase_requisition", "purchase_order", "goods_receipt"} {
		if !models[want] {
			t.Fatalf("missing model %s", want)
		}
	}
}
