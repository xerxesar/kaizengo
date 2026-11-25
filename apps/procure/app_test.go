package procure

import (
	"testing"

	"kaizengo/packages/sdk-go/appspec"
)

func TestPurchaseWorkflowSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Workflows) != 1 || spec.Workflows[0].TriggerRef("procure") != "procure.submitRequest" {
		t.Fatalf("workflow %+v", spec.Workflows)
	}
	if got := spec.Workflows[0].Steps[2].OpRef("procure"); got != "inventory.createReceiptDraft" {
		t.Fatalf("receipt step %s", got)
	}
	if got := spec.Workflows[0].Steps[3].OpRef("procure"); got != "billing.createInvoiceDraft" {
		t.Fatalf("invoice step %s", got)
	}
}
