package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func taskWorkflowSpec() appspec.AppSpec {
	return appspec.AppSpec{
		Name: "procure",
		Workflows: []appspec.WorkflowSpec{{
			Name:    "purchaseApproval",
			Trigger: appspec.WorkflowTriggerSpec{Command: "requestApproval"},
			Record:  appspec.WorkflowRecordSpec{Model: "purchase_request", StatusField: "status"},
			Steps: []appspec.WorkflowStepSpec{
				{ID: "qc", Type: appspec.StepDuty, Name: "Purchase Approval"},
			},
		}},
	}
}

func TestPublishScreenInjectsDutiesPaneForDutyTargetModel(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "RequestForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "row",
			Resizable: true,
			Items: []appspec.ViewLayoutSpec{
				{Component: "form", Span: 10},
				{Component: "relations", Span: 2},
			},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "purchase_request"},
			{ID: "relations", Kind: "relations", Model: "purchase_request"},
		},
	}
	out := publishScreen(nil, taskWorkflowSpec(), sc)
	screen := findView(out, "RequestForm")
	if screen == nil || screen.Layout == nil {
		t.Fatalf("screen view missing: %+v", out)
	}
	items := screen.Layout.Items
	want := []string{"form", "form_history", "form_duties", "relations"}
	if len(items) != len(want) {
		t.Fatalf("expected %v, got %+v", want, items)
	}
	for i, w := range want {
		if items[i].Component != w {
			t.Fatalf("item[%d] = %q, want %q (all %+v)", i, items[i].Component, w, items)
		}
	}
	tasksView := findView(out, "RequestForm.form_duties")
	if tasksView == nil || tasksView.Kind != views.DutiesView || tasksView.Model != "purchase_request" {
		t.Fatalf("synthetic duties view missing: %+v", out)
	}
	if tasksView.Label != autoDutiesLabel || tasksView.LabelKey != autoDutiesLabelKey {
		t.Fatalf("tasks labels: %+v", tasksView)
	}
	if !containsString(screen.Components, "form_duties") {
		t.Fatalf("screen components missing synthetic duties: %+v", screen.Components)
	}
}

func TestPublishScreenSkipsDutiesPaneWithoutDutyWorkflow(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "TopicForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "column",
			Items:     []appspec.ViewLayoutSpec{{Component: "form"}},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "topic"},
		},
	}
	out := publishScreen(nil, appspec.AppSpec{}, sc)
	if findView(out, "TopicForm.form_duties") != nil {
		t.Fatalf("unexpected synthetic duties view: %+v", out)
	}
}

func TestPublishScreenSkipsDutiesPaneWhenExplicit(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "CustomForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "row",
			Items:     []appspec.ViewLayoutSpec{{Component: "form", Span: 4}, {Component: "myduties", Span: 2}},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "purchase_request"},
			{ID: "myduties", Kind: "duties", Model: "purchase_request"},
		},
	}
	out := publishScreen(nil, taskWorkflowSpec(), sc)
	if findView(out, "CustomForm.form_duties") != nil {
		t.Fatalf("explicit tasks component should not be duplicated: %+v", out)
	}
}

func TestDutyTargetModels(t *testing.T) {
	models := dutyTargetModels(taskWorkflowSpec())
	if !models["purchase_request"] {
		t.Fatalf("expected purchase_request target, got %v", models)
	}
	noRecord := appspec.AppSpec{Workflows: []appspec.WorkflowSpec{{
		Name:  "w",
		Steps: []appspec.WorkflowStepSpec{{ID: "qc", Type: appspec.StepDuty, Name: "QC"}},
	}}}
	if len(dutyTargetModels(noRecord)) != 0 {
		t.Fatalf("duty step without record model targets nothing, got %v", dutyTargetModels(noRecord))
	}
}
