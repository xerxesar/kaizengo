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

func TestJobOutEdgeDoesNotSchedulePulseTargets(t *testing.T) {
	flow := appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
		{From: "escalate", To: "critical"},
	}}
	def := appspec.WorkflowSpec{
		Steps: []appspec.WorkflowStepSpec{
			{ID: "escalate", Type: appspec.StepJob},
			{ID: "critical", Type: appspec.StepNotify},
		},
		Flow: flow,
	}
	byKey := map[string]*Step{
		"escalate":  {Key: "escalate", Status: StepSucceeded, Spec: def.Steps[0], Output: map[string]any{"released": "connector"}},
		"critical":  {Key: "critical", Status: StepPending, Spec: def.Steps[1]},
	}
	if stepReady("critical", def.Steps[1], appspec.ResolvedFlow(def), byKey) {
		t.Fatal("critical must only run from job pulse, not when the job step succeeds")
	}
}