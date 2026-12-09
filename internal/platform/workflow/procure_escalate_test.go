package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

func TestPersistJobPulsesOutNotifiesEachTick(t *testing.T) {
	now := time.Date(2026, 12, 7, 8, 0, 0, 0, time.UTC)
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
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "gate"},
			{From: "gate", To: "escalate", When: appspec.EdgeWhenNo, Input: appspec.EdgeJobRun},
			{From: "gate", To: "wait", When: appspec.EdgeWhenNo},
			{From: "gate", To: "done", When: appspec.EdgeWhenYes},
			{From: "gate", To: "escalate", When: appspec.EdgeWhenYes, Input: appspec.EdgeJobRelease},
			{From: "escalate", To: "manager"},
			{From: "escalate", To: "critical"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "gate", Type: appspec.StepCondition, Field: "$.input.status", Op: "eq", Value: "approved"},
			{ID: "escalate", Type: appspec.StepJob, Schedule: "* * * * *", Persist: true},
			{ID: "manager", Type: appspec.StepNotify, To: "role:manager", Message: "manager nudge"},
			{ID: "critical", Type: appspec.StepNotify, To: "role:admin", Level: "critical", Message: "critical"},
			{ID: "wait", Type: appspec.StepHold, Command: "approveRequest"},
			{ID: "done", Type: appspec.StepNotify, To: "role:admin", Message: "ok"},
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
	runs, err := wf.Runs(context.Background(), "org")
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %+v err %v", runs, err)
	}
	runID := runs[0].ID
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "escalate", "org", runID, "escalate"); err != nil || !ok {
		t.Fatalf("escalate not armed ok=%v err=%v", ok, err)
	}
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, err := wf.Notifications(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	var manager, critical int
	for _, n := range notes {
		if n.Message == "manager nudge" {
			manager++
		}
		if n.Message == "critical" && n.Status == NoteStatusCritical {
			critical++
		}
	}
	if manager != 1 || critical != 1 {
		t.Fatalf("notifications %+v", notes)
	}
	now = now.Add(time.Minute)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	notes, err = wf.Notifications(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	manager, critical = 0, 0
	for _, n := range notes {
		if n.Message == "manager nudge" {
			manager++
		}
		if n.Message == "critical" && n.Status == NoteStatusCritical {
			critical++
		}
	}
	if manager != 2 || critical != 2 {
		t.Fatalf("second tick notifications %+v", notes)
	}
}