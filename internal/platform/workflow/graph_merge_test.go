package workflow

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestMergeStepReadyAfterConditionAndHold(t *testing.T) {
	flow := appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
		{From: appspec.TriggerNode, To: "gate"},
		{From: "gate", To: "nudge", When: appspec.EdgeWhenNo, Input: appspec.EdgeJobRun},
		{From: "gate", To: "approve", When: appspec.EdgeWhenNo},
		{From: "gate", To: "done", When: appspec.EdgeWhenYes},
		{From: "approve", To: "done"},
	}}
	def := appspec.WorkflowSpec{
		Steps: []appspec.WorkflowStepSpec{
			{ID: "gate", Type: appspec.StepCondition},
			{ID: "nudge", Type: appspec.StepJob},
			{ID: "approve", Type: appspec.StepHold},
			{ID: "done", Type: appspec.StepNotify},
		},
		Flow: flow,
	}
	byKey := map[string]*Step{
		"gate":    {Key: "gate", Status: StepSucceeded, Spec: def.Steps[0], Output: map[string]any{"result": false}},
		"nudge":   {Key: "nudge", Status: StepSucceeded},
		"approve": {Key: "approve", Status: StepSucceeded, Spec: def.Steps[2]},
		"done":    {Key: "done", Status: StepPending, Spec: def.Steps[3]},
	}
	if !stepReady("done", def.Steps[3], appspec.ResolvedFlow(def), byKey) {
		t.Fatal("done should be ready after gate no and approve succeed")
	}
}