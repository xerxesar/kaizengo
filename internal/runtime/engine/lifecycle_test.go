package engine

import (
	"encoding/json"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func lifecycleTestModel() appspec.ModelSpec {
	return appspec.ModelSpec{
		Name: "order",
		Fields: []appspec.FieldSpec{
			{Name: "title", Type: "string", EditableIn: []string{"draft"}},
			{
				Name: "status", Type: "enum", Readonly: true,
				Values: []string{"draft", "active", "done"},
				Lifecycle: &appspec.LifecycleSpec{Transitions: []appspec.TransitionSpec{
					{ID: "activate", From: []string{"draft"}, To: []string{"active"}, Command: "activateOrder"},
					{ID: "complete", From: []string{"active"}, To: []string{"done"}, System: true},
				}},
			},
		},
	}
}

func TestValidateLifecycleTransition(t *testing.T) {
	model := lifecycleTestModel()
	rec := Record{"status": "draft"}

	if err := validateLifecycleTransition(model, "activateOrder", rec, map[string]any{"status": "active"}); err != nil {
		t.Fatal(err)
	}

	if err := validateLifecycleTransition(model, "activateOrder", rec, map[string]any{"status": "done"}); err == nil {
		t.Fatal("expected target rejection")
	}

	rec["status"] = "active"
	if err := validateLifecycleTransition(model, "activateOrder", rec, map[string]any{"status": "active"}); err == nil {
		t.Fatal("expected source rejection")
	}
}

func TestValidateEditableIn(t *testing.T) {
	model := lifecycleTestModel()

	if err := validateEditableIn(model, Record{"status": "draft"}, map[string]any{"title": "new"}); err != nil {
		t.Fatal(err)
	}

	if err := validateEditableIn(model, Record{"status": "active"}, map[string]any{"title": "new"}); err == nil {
		t.Fatal("expected locked field rejection")
	}

	if err := validateEditableIn(model, Record{"status": "active"}, map[string]any{"status": "done"}); err != nil {
		t.Fatal(err)
	}
}

func TestActionsDeriveLifecycleDomainAndResource(t *testing.T) {
	spec := appspec.AppSpec{Name: "orders"}
	actions := actionsFromView(spec, lifecycleTestModel(), []appspec.ViewActionSpec{
		{
			ID: "activate", Command: "activateOrder",
			Domain: [][]any{{"workflowRunId", "!=", ""}},
		},
	})
	if len(actions) != 1 {
		t.Fatalf("actions = %+v", actions)
	}

	action := actions[0]
	if action.Resource != "orders.command.ordersActivateOrder" {
		t.Fatalf("resource = %q", action.Resource)
	}

	var clauses [][]any
	if err := json.Unmarshal([]byte(action.Domain), &clauses); err != nil {
		t.Fatalf("domain %q: %v", action.Domain, err)
	}

	if len(clauses) != 2 {
		t.Fatalf("clauses = %+v", clauses)
	}

	if clauses[0][0] != "workflowRunId" || clauses[1][0] != "status" || clauses[1][1] != "in" {
		t.Fatalf("clauses = %+v", clauses)
	}
}
