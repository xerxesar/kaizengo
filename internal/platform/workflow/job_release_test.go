package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

func TestJobReleaseConnectorDisarmsPersist(t *testing.T) {
	now := time.Date(2026, 12, 7, 8, 0, 0, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"m1"}, nil }
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "escalate",
		Trigger: appspec.WorkflowTriggerSpec{Command: "submitRequest"},
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "gate"},
			{From: "gate", To: "nudge", When: appspec.EdgeWhenNo, Input: appspec.EdgeJobRun},
			{From: "gate", To: "approve", When: appspec.EdgeWhenNo},
			{From: "gate", To: "done", When: appspec.EdgeWhenYes},
			{From: "approve", To: "nudge", Input: appspec.EdgeJobRelease},
			{From: "approve", To: "done"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "gate", Type: appspec.StepCondition, Field: "$.input.status", Op: "eq", Value: "approved"},
			{ID: "nudge", Type: appspec.StepJob, Schedule: "0 * * * *", Persist: true, To: "role:admin", Message: "waiting"},
			{ID: "approve", Type: appspec.StepHold, Command: "approveRequest"},
			{ID: "done", Type: appspec.StepNotify, To: "role:admin", Message: "ok"},
		},
	}}}
	wf.Bind(spec)
	store := job.NewMemory()
	jr := wireJobs(wf, store, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-1", "status": "approval"},
	})
	for i := 0; i < 8; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	run, steps, err := wf.Run(context.Background(), wf.lastRunID(t))
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]string{}
	for _, st := range steps {
		by[st.Key] = st.Status
	}
	if by["nudge"] != StepWaiting {
		t.Fatalf("nudge should wait %+v", by)
	}
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "approveRequest",
		Result: map[string]any{"id": "pr-1", "status": "approved"},
	})
	for i := 0; i < 8; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	run, steps, err = wf.Run(context.Background(), run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("run %s err %s", run.Status, run.Error)
	}
	for _, st := range steps {
		if st.Key == "nudge" && st.Status != StepSucceeded {
			t.Fatalf("nudge %s", st.Status)
		}
	}
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "nudge", "org", run.ID, "nudge"); err != nil || ok {
		t.Fatalf("schedule still armed ok=%v err=%v", ok, err)
	}
}

func (rt *Runtime) lastRunID(t *testing.T) string {
	t.Helper()
	runs, err := rt.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %+v err %v", runs, err)
	}
	return runs[0].ID
}
