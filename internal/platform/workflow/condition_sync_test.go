package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

// Old graph allowed gate before hold input was final; approve must release persist jobs.
func TestHoldApproveResyncsStaleGateAndReleasesPersist(t *testing.T) {
	now := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"u1"}, nil }
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "purchaseApproval",
		Trigger: appspec.WorkflowTriggerSpec{Command: "requestApproval"},
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "notify"},
			{From: "notify", To: "gate"},
			{From: "notify", To: "wait"},
			{From: "gate", To: "escalate", When: appspec.EdgeWhenNo, Input: appspec.EdgeJobRun},
			{From: "gate", To: "escalate", When: appspec.EdgeWhenYes, Input: appspec.EdgeJobRelease},
			{From: "escalate", To: "critical"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "notify", Type: appspec.StepNotify, To: "role:admin", Message: "submitted"},
			{ID: "gate", Type: appspec.StepCondition, Field: "$.input.status", Op: "eq", Value: "approved"},
			{ID: "escalate", Type: appspec.StepJob, Schedule: "* * * * *", Persist: true},
			{ID: "critical", Type: appspec.StepNotify, To: "role:admin", Message: "critical"},
			{ID: "wait", Type: appspec.StepHold, Command: "approveRequest"},
		},
	}}}
	wf.Bind(spec)
	jobStore := job.NewMemory()
	jr := wireJobs(wf, jobStore, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "requestApproval",
		Result: map[string]any{"id": "pr-1", "status": "approval"},
	})
	for i := 0; i < 10; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runID := wf.lastRunID(t)
	if _, ok, err := jobStore.GetSchedule(context.Background(), "procure", "escalate", "org", runID, "escalate"); err != nil || !ok {
		t.Fatalf("escalate should arm before approve ok=%v err=%v", ok, err)
	}
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "approveRequest",
		Result: map[string]any{"id": "pr-1", "status": "approved"},
	})
	for i := 0; i < 6; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if _, ok, err := jobStore.GetSchedule(context.Background(), "procure", "escalate", "org", runID, "escalate"); err != nil || ok {
		t.Fatalf("escalate schedule should be gone ok=%v err=%v", ok, err)
	}
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, _ := wf.Notifications(context.Background(), "org")
	for _, n := range notes {
		if n.RunID == runID && n.Message == "critical" {
			t.Fatalf("critical after approve %+v", notes)
		}
	}
}