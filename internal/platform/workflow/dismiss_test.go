package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

func TestDismissStopsPersistJobAndMarksInboxRead(t *testing.T) {
	now := time.Date(2026, 12, 9, 8, 0, 0, 0, time.UTC)
	store := NewMemoryStore()
	wf := New(store, &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"u1"}, nil }
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "wf",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "escalate"},
			{From: "escalate", To: "critical"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "escalate", Type: appspec.StepJob, Schedule: "* * * * *", Persist: true},
			{ID: "critical", Type: appspec.StepNotify, To: "role:admin", Message: "critical"},
		},
	}}}
	wf.Bind(spec)
	jobStore := job.NewMemory()
	jr := wireJobs(wf, jobStore, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "go",
		Result: map[string]any{"id": "1"},
	})
	for i := 0; i < 4; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runID := wf.lastRunID(t)
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, _ := wf.Notifications(context.Background(), "org")
	if len(notes) == 0 {
		t.Fatal("expected notification before dismiss")
	}
	run, err := wf.Dismiss(context.Background(), "org", runID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunDismissed {
		t.Fatalf("status %s", run.Status)
	}
	schedules, err := jobStore.ListStepSchedules(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range schedules {
		if row.WorkflowRunID == runID {
			t.Fatalf("schedule still armed %+v", schedules)
		}
	}
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, _ = wf.Notifications(context.Background(), "org")
	var unread int
	for _, n := range notes {
		if n.RunID == runID && !n.Read {
			unread++
		}
	}
	if unread != 0 {
		t.Fatalf("run notifications still unread")
	}
}