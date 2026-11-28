package workflow

import (
	"encoding/json"
	"testing"

	"kaizengo/packages/sdk-go/appspec"
)

func TestEvalWorkflowCriteriaAND(t *testing.T) {
	in := map[string]any{"amount": 50, "status": "draft"}
	raw, _ := json.Marshal([]any{
		"&",
		[]any{"$.input.amount", ">", 10},
		[]any{"$.input.amount", "<", 100},
	})
	ok, err := evalWorkflowCriteria(raw, in, nil)
	if err != nil || !ok {
		t.Fatalf("ok=%v err=%v", ok, err)
	}
}

func TestEvalWorkflowCriteriaOR(t *testing.T) {
	in := map[string]any{"amount": 5}
	raw, _ := json.Marshal([]any{
		"|",
		[]any{"$.input.amount", ">", 100},
		[]any{"$.input.amount", "<", 10},
	})
	ok, err := evalWorkflowCriteria(raw, in, nil)
	if err != nil || !ok {
		t.Fatalf("ok=%v err=%v", ok, err)
	}
}

func TestEvalWorkflowCriteriaLegacyGtOp(t *testing.T) {
	in := map[string]any{"amount": 150}
	raw, _ := json.Marshal([]any{[]any{"$.input.amount", "gt", 100}})
	ok, err := evalWorkflowCriteria(raw, in, nil)
	if err != nil || !ok {
		t.Fatalf("gt op: ok=%v err=%v", ok, err)
	}
}

func TestEvalConditionStepIgnoresNullCriteria(t *testing.T) {
	spec := appspec.WorkflowStepSpec{
		Field:    "$.input.amount",
		Op:       "gt",
		Value:    "100",
		Criteria: appspec.WorkflowCriteria("null"),
	}
	ok, err := evalConditionStep(spec, map[string]any{"amount": 50}, nil)
	if err != nil || ok {
		t.Fatalf("legacy: ok=%v err=%v", ok, err)
	}
}

func TestEvalConditionStepPrefersCriteria(t *testing.T) {
	raw, _ := json.Marshal([]any{[]any{"$.input.amount", ">", 100}})
	spec := appspec.WorkflowStepSpec{
		Field:    "$.input.amount",
		Op:       "gt",
		Value:    "0",
		Criteria: appspec.WorkflowCriteria(raw),
	}
	ok, err := evalConditionStep(spec, map[string]any{"amount": 50}, nil)
	if err != nil || ok {
		t.Fatalf("criteria wins: ok=%v err=%v", ok, err)
	}
}