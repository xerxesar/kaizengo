package workflow

import (
	"encoding/json"
	"testing"

	"kaizengo/packages/sdk-go/appspec"
)

func TestEvalConditionNumeric(t *testing.T) {
	in := map[string]any{"amount": 50}
	spec := appspec.WorkflowStepSpec{Field: "$.input.amount", Op: "gt", Value: "100"}
	ok, err := evalCondition(spec, in, nil)
	if err != nil {
		t.Fatal(err)
	}
	if ok {
		t.Fatal("expected amount 50 > 100 to be false")
	}
	spec.Value = "10"
	ok, err = evalCondition(spec, in, nil)
	if err != nil || !ok {
		t.Fatalf("50 > 10: ok=%v err=%v", ok, err)
	}
}

func TestEvalConditionMissingField(t *testing.T) {
	spec := appspec.WorkflowStepSpec{Field: "$.input.amount", Op: "gt", Value: "100"}
	_, err := evalCondition(spec, map[string]any{}, nil)
	if err == nil {
		t.Fatal("expected error for missing amount")
	}
}

func TestEvalConditionJSONNumber(t *testing.T) {
	n := json.Number("50")
	in := map[string]any{"amount": n}
	spec := appspec.WorkflowStepSpec{Field: "$.input.amount", Op: "gt", Value: "100"}
	ok, err := evalCondition(spec, in, nil)
	if err != nil {
		t.Fatal(err)
	}
	if ok {
		t.Fatal("json.Number 50 should not be > 100")
	}
}