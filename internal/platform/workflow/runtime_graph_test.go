package workflow

import (
	"context"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/engine"
)

func TestConditionBranches(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	spec := appspec.WorkflowSpec{
		Name:    "branch",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Flow: appspec.WorkflowFlowSpec{
			Edges: []appspec.WorkflowEdgeSpec{
				{From: appspec.TriggerNode, To: "check"},
				{From: "check", To: "high", When: appspec.EdgeWhenYes},
				{From: "check", To: "low", When: appspec.EdgeWhenNo},
				{From: "high", To: "done"},
				{From: "low", To: "done"},
			},
		},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "check", Type: appspec.StepCondition, Field: "$.input.amount", Op: "gte", Value: "100"},
			{ID: "high", Type: appspec.StepNotify, To: "user:high"},
			{ID: "low", Type: appspec.StepNotify, To: "user:low"},
			{ID: "done", Type: appspec.StepNotify, To: "user:done"},
		},
	}
	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{spec}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "u", App: "app", Name: "go",
		Result: map[string]any{"amount": 50},
	})
	for i := 0; i < 6; i++ {
		if err := rt.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %v err %v", runs, err)
	}
	run, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status %s", run.Status)
	}
	byKey := map[string]string{}
	for _, st := range steps {
		byKey[st.Key] = st.Status
	}
	if byKey["high"] != StepSkipped {
		t.Fatalf("high %s", byKey["high"])
	}
	if byKey["low"] != StepSucceeded || byKey["done"] != StepSucceeded {
		t.Fatalf("steps %+v", byKey)
	}
}

func TestConditionBranchesGT(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	spec := appspec.WorkflowSpec{
		Name:    "branchGt",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Flow: appspec.WorkflowFlowSpec{
			Edges: []appspec.WorkflowEdgeSpec{
				{From: appspec.TriggerNode, To: "check"},
				{From: "check", To: "high", When: appspec.EdgeWhenYes},
				{From: "check", To: "low", When: appspec.EdgeWhenNo},
			},
		},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "check", Type: appspec.StepCondition, Field: "$.input.amount", Op: "gt", Value: "100"},
			{ID: "high", Type: appspec.StepNotify, To: "user:high"},
			{ID: "low", Type: appspec.StepNotify, To: "user:low"},
		},
	}
	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{spec}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "u", App: "app", Name: "go",
		Result: map[string]any{"amount": 50},
	})
	for i := 0; i < 4; i++ {
		if err := rt.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %v err %v", runs, err)
	}
	_, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	byKey := map[string]string{}
	for _, st := range steps {
		byKey[st.Key] = st.Status
	}
	if byKey["high"] != StepSkipped || byKey["low"] != StepSucceeded {
		t.Fatalf("gt 50 vs 100: %+v", byKey)
	}
}

func TestConditionYesSkipsHoldOnOtherBranch(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	spec := appspec.WorkflowSpec{
		Name:    "procureShape",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Flow: appspec.WorkflowFlowSpec{
			Edges: []appspec.WorkflowEdgeSpec{
				{From: appspec.TriggerNode, To: "check"},
				{From: "check", To: "managers", When: appspec.EdgeWhenNo},
				{From: "managers", To: "hold"},
				{From: "hold", To: "after"},
				{From: "check", To: "lalala", When: appspec.EdgeWhenYes},
			},
		},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "managers", Type: appspec.StepNotify, To: "role:admin", Message: "submitted"},
			{ID: "hold", Type: appspec.StepHold, Command: "approveRequest"},
			{ID: "after", Type: appspec.StepNotify, To: "role:admin", Message: "after"},
			{ID: "check", Type: appspec.StepCondition, Field: "$.input.amount", Op: "gte", Value: "100"},
			{ID: "lalala", Type: appspec.StepNotify, To: "role:admin", Message: "LALALA"},
		},
	}
	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{spec}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "u", App: "app", Name: "go",
		Result: map[string]any{"amount": 150},
	})
	for i := 0; i < 6; i++ {
		if err := rt.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %v err %v", runs, err)
	}
	run, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status %s", run.Status)
	}
	byKey := map[string]string{}
	for _, st := range steps {
		byKey[st.Key] = st.Status
	}
	if byKey["lalala"] != StepSucceeded {
		t.Fatalf("lalala %s steps %+v", byKey["lalala"], byKey)
	}
	if byKey["managers"] != StepSkipped || byKey["hold"] != StepSkipped || byKey["after"] != StepSkipped {
		t.Fatalf("dead branch %+v", byKey)
	}
	notes, err := rt.store.ListNotifications(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	var saw bool
	for _, n := range notes {
		if n.Message == "LALALA" {
			saw = true
		}
	}
	if !saw {
		t.Fatalf("notifications %+v", notes)
	}
}

func TestJoinAnyIgnoresSkippedBranch(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	spec := appspec.WorkflowSpec{
		Name:    "joinAnyHold",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Flow: appspec.WorkflowFlowSpec{
			Edges: []appspec.WorkflowEdgeSpec{
				{From: appspec.TriggerNode, To: "check"},
				{From: "check", To: "high", When: appspec.EdgeWhenYes},
				{From: "check", To: "low", When: appspec.EdgeWhenNo},
				{From: "high", To: "wait"},
				{From: "wait", To: "merge"},
				{From: "low", To: "merge"},
			},
		},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "check", Type: appspec.StepCondition, Field: "$.input.amount", Op: "gte", Value: "100"},
			{ID: "high", Type: appspec.StepNotify, To: "user:high", Message: "high"},
			{ID: "low", Type: appspec.StepNotify, To: "user:low", Message: "low"},
			{ID: "wait", Type: appspec.StepHold, Command: "resume"},
			{ID: "merge", Type: appspec.StepNotify, To: "user:done", Message: "done", Join: appspec.JoinAny},
		},
	}
	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{spec}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "u", App: "app", Name: "go",
		Result: map[string]any{"amount": 150},
	})
	for i := 0; i < 6; i++ {
		if err := rt.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %v err %v", runs, err)
	}
	run, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunWaiting {
		t.Fatalf("status %s", run.Status)
	}
	byKey := map[string]string{}
	for _, st := range steps {
		byKey[st.Key] = st.Status
	}
	if byKey["wait"] != StepWaiting || byKey["merge"] != StepPending || byKey["low"] != StepSkipped {
		t.Fatalf("steps %+v", byKey)
	}
	notes, err := rt.store.ListNotifications(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range notes {
		if n.Message == "done" {
			t.Fatalf("merge ran before resume: %+v", notes)
		}
	}
}

func TestRunKeepsWorkflowGraphAfterRebind(t *testing.T) {
	rt := New(NewMemoryStore(), &fakeInvoke{})
	branchFlow := func(lowID, highID string) appspec.WorkflowSpec {
		return appspec.WorkflowSpec{
			Name:    "branch",
			Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
			Flow: appspec.WorkflowFlowSpec{
				Edges: []appspec.WorkflowEdgeSpec{
					{From: appspec.TriggerNode, To: "check"},
					{From: "check", To: highID, When: appspec.EdgeWhenYes},
					{From: "check", To: lowID, When: appspec.EdgeWhenNo},
				},
			},
			Steps: []appspec.WorkflowStepSpec{
				{ID: "check", Type: appspec.StepCondition, Field: "$.input.amount", Op: "gte", Value: "100"},
				{ID: lowID, Type: appspec.StepNotify, To: "user:low"},
				{ID: highID, Type: appspec.StepNotify, To: "user:high"},
			},
		}
	}
	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{branchFlow("low", "high")}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "u", App: "app", Name: "go",
		Result: map[string]any{"amount": 50},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %v err %v", runs, err)
	}
	runID := runs[0].ID

	rt.Bind(appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{branchFlow("lowV2", "highV2")}})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	run, steps, err := rt.Run(context.Background(), runID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status %s", run.Status)
	}
	byKey := map[string]string{}
	for _, st := range steps {
		byKey[st.Key] = st.Status
	}
	if byKey["low"] != StepSucceeded || byKey["high"] != StepSkipped {
		t.Fatalf("run should follow snapshotted graph, got %+v def steps %d", byKey, len(run.Definition.Steps))
	}
	if _, ok := byKey["lowV2"]; ok {
		t.Fatal("rebound workflow steps should not affect an in-flight run")
	}
}
