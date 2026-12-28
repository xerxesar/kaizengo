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
				{ID: "qc", Type: appspec.StepTask, Name: "Purchase Approval"},
			},
		}},
	}
}

func TestPublishScreenInjectsTasksPaneForTaskTargetModel(t *testing.T) {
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
	want := []string{"form", "form_history", "form_tasks", "relations"}
	if len(items) != len(want) {
		t.Fatalf("expected %v, got %+v", want, items)
	}
	for i, w := range want {
		if items[i].Component != w {
			t.Fatalf("item[%d] = %q, want %q (all %+v)", i, items[i].Component, w, items)
		}
	}
	tasksView := findView(out, "RequestForm.form_tasks")
	if tasksView == nil || tasksView.Kind != views.TasksView || tasksView.Model != "purchase_request" {
		t.Fatalf("synthetic tasks view missing: %+v", out)
	}
	if tasksView.Label != autoTasksLabel || tasksView.LabelKey != autoTasksLabelKey {
		t.Fatalf("tasks labels: %+v", tasksView)
	}
	if !containsString(screen.Components, "form_tasks") {
		t.Fatalf("screen components missing synthetic tasks: %+v", screen.Components)
	}
}

func TestPublishScreenSkipsTasksPaneWithoutTaskWorkflow(t *testing.T) {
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
	if findView(out, "TopicForm.form_tasks") != nil {
		t.Fatalf("unexpected synthetic tasks view: %+v", out)
	}
}

func TestPublishScreenSkipsTasksPaneWhenExplicit(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "CustomForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "row",
			Items:     []appspec.ViewLayoutSpec{{Component: "form", Span: 4}, {Component: "mytasks", Span: 2}},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "purchase_request"},
			{ID: "mytasks", Kind: "tasks", Model: "purchase_request"},
		},
	}
	out := publishScreen(nil, taskWorkflowSpec(), sc)
	if findView(out, "CustomForm.form_tasks") != nil {
		t.Fatalf("explicit tasks component should not be duplicated: %+v", out)
	}
}

func TestTaskTargetModels(t *testing.T) {
	models := taskTargetModels(taskWorkflowSpec())
	if !models["purchase_request"] {
		t.Fatalf("expected purchase_request target, got %v", models)
	}
	noRecord := appspec.AppSpec{Workflows: []appspec.WorkflowSpec{{
		Name:  "w",
		Steps: []appspec.WorkflowStepSpec{{ID: "qc", Type: appspec.StepTask, Name: "QC"}},
	}}}
	if len(taskTargetModels(noRecord)) != 0 {
		t.Fatalf("task step without record model targets nothing, got %v", taskTargetModels(noRecord))
	}
}
