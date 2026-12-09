package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

func TestHoldRejectDisarmsPersistEscalation(t *testing.T) {
	now := time.Date(2026, 12, 9, 8, 0, 0, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(_ context.Context, _, role string) ([]string, error) {
		if role == "manager" {
			return []string{"m1"}, nil
		}
		return []string{"admin1"}, nil
	}
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "purchaseApproval",
		Trigger: appspec.WorkflowTriggerSpec{Command: "requestApproval"},
		Record: appspec.WorkflowRecordSpec{
			Model: "purchase_request", StatusField: "status",
			Reject: "rejected", Fail: "failed",
		},
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "gate"},
			{From: "gate", To: "escalate", When: appspec.EdgeWhenNo, Input: appspec.EdgeJobRun},
			{From: "gate", To: "wait", When: appspec.EdgeWhenNo},
			{From: "escalate", To: "critical"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "gate", Type: appspec.StepCondition, Field: "$.input.status", Op: "eq", Value: "approved"},
			{ID: "escalate", Type: appspec.StepJob, Schedule: "* * * * *", Persist: true},
			{ID: "critical", Type: appspec.StepNotify, To: "role:admin", Level: "critical", Message: "critical"},
			{ID: "wait", Type: appspec.StepHold, Command: "approveRequest"},
		},
	}}}
	wf.Bind(spec)
	store := job.NewMemory()
	jr := wireJobs(wf, store, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "requestApproval",
		Result: map[string]any{"id": "pr-1", "status": "approval"},
	})
	for i := 0; i < 8; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runID := wf.lastRunID(t)
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "escalate", "org", runID, "escalate"); err != nil || !ok {
		t.Fatalf("escalate should be armed ok=%v err=%v", ok, err)
	}
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "approveRequest",
		Args: map[string]any{"id": "pr-1", "status": "rejected"},
		Result: map[string]any{"id": "pr-1", "status": "rejected"},
	})
	for i := 0; i < 4; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	run, steps, err := wf.Run(context.Background(), runID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunFailed {
		t.Fatalf("run status %s", run.Status)
	}
	for _, st := range steps {
		if st.Key == "wait" && st.Status != StepFailed {
			t.Fatalf("wait %s", st.Status)
		}
	}
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "escalate", "org", runID, "escalate"); err != nil || ok {
		t.Fatalf("escalate schedule should be gone ok=%v err=%v", ok, err)
	}
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, err := wf.Notifications(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	for _, n := range notes {
		if n.Message == "critical" {
			t.Fatalf("critical after reject %+v", notes)
		}
	}
}