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
	var approvalTask *appspec.WorkflowStepSpec
	for i := range spec.Workflows[0].Steps {
		step := &spec.Workflows[0].Steps[i]
		if step.ID == "inventoryQc" {
			approvalTask = step
		}
		if step.Kind() == appspec.StepHold || step.Kind() == appspec.StepJob {
			t.Fatalf("task approval workflow should not hand-code hold/job escalation: %+v", *step)
		}
	}
	if approvalTask == nil || approvalTask.Kind() != appspec.StepTask || approvalTask.TaskKind != "approval" || approvalTask.Name != "Purchase Approval" {
		t.Fatalf("task step %+v", approvalTask)
	}
	if approvalTask.Escalation == nil || approvalTask.Escalation.AfterMinutes != 1 || approvalTask.Escalation.RepeatMinutes != 1 || approvalTask.Escalation.Max != 3 {
		t.Fatalf("escalation %+v", approvalTask.Escalation)
	}
	if len(approvalTask.OnEscalate) != 2 || approvalTask.OnEscalate[0].To != "role:manager" || approvalTask.OnEscalate[1].Level != "critical" {
		t.Fatalf("escalation triggers %+v", approvalTask.OnEscalate)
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
