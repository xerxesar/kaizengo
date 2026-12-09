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
	if len(spec.Workflows) != 1 || spec.Workflows[0].Name != "purchaseApproval" || spec.Workflows[0].TriggerRef("procure") != "procure.requestApproval" {
		t.Fatalf("workflow %+v", spec.Workflows)
	}
	if spec.Workflows[0].Record.Start != "approval" {
		t.Fatalf("record start %q", spec.Workflows[0].Record.Start)
	}
	var receipt, invoice string
	for _, step := range spec.Workflows[0].Steps {
		switch step.ID {
		case "draftReceipt":
			receipt = step.OpRef("procure")
		case "draftInvoice":
			invoice = step.OpRef("procure")
		}
	}
	if receipt != "inventory.createReceiptDraft" {
		t.Fatalf("receipt step %s", receipt)
	}
	if invoice != "billing.createInvoiceDraft" {
		t.Fatalf("invoice step %s", invoice)
	}
}
