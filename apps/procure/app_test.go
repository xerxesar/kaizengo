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
	if spec.Workflows[0].Record.Start != "inprogress" || spec.Workflows[0].Record.Reject != "rejected" || spec.Workflows[0].Record.Done != "done" {
		t.Fatalf("record %+v", spec.Workflows[0].Record)
	}
	var approvalDuty *appspec.WorkflowStepSpec
	for i := range spec.Workflows[0].Steps {
		step := &spec.Workflows[0].Steps[i]
		if step.ID == "inventoryQc" {
			approvalDuty = step
		}
		if step.Kind() == appspec.StepHold || step.Kind() == appspec.StepJob {
			t.Fatalf("duty approval workflow should not hand-code hold/job escalation: %+v", *step)
		}
	}
	if approvalDuty == nil || approvalDuty.Kind() != appspec.StepDuty || approvalDuty.DutyKind != "approval" || approvalDuty.Name != "Purchase Approval" {
		t.Fatalf("duty step %+v", approvalDuty)
	}
	if approvalDuty.Escalation == nil || approvalDuty.Escalation.AfterMinutes != 1 || approvalDuty.Escalation.RepeatMinutes != 1 || approvalDuty.Escalation.Max != 3 {
		t.Fatalf("escalation %+v", approvalDuty.Escalation)
	}
	if len(approvalDuty.OnEscalate) != 2 || approvalDuty.OnEscalate[0].To != "role:manager" || approvalDuty.OnEscalate[1].Level != "critical" {
		t.Fatalf("escalation triggers %+v", approvalDuty.OnEscalate)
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
