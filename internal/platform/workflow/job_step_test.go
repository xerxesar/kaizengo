package workflow

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"
)

func wireJobs(wf *Runtime, store *job.MemoryStore, now *time.Time) *job.Runtime {
	jr := job.New(store, nil)
	jr.SetClock(func() time.Time { return *now })
	jr.SetOrgs(func(context.Context) ([]string, error) { return []string{"org"}, nil })
	jr.SetUsers(func(context.Context, string, string) ([]string, error) { return []string{"m1"}, nil })
	jr.SetHooks(job.Hooks{
		StartWorkflow: wf.StartNamed,
		Notify: func(ctx context.Context, orgID, audience, message, workflowRunID, stepKey, level string, sendMail bool) error {
			return wf.Deliver(ctx, orgID, audience, message, workflowRunID, stepKey, level, sendMail)
		},
		PulseOut: wf.PulseJobOut,
		StepDone: wf.FinishJobStep,
	})
	wf.jobRT = jr
	return jr
}

func TestScheduleTriggerStartsWorkflow(t *testing.T) {
	now := time.Date(2026, 12, 7, 9, 0, 30, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"m1"}, nil }
	spec := appspec.AppSpec{Name: "app", Workflows: []appspec.WorkflowSpec{{
		Name:    "weekly",
		Trigger: appspec.WorkflowTriggerSpec{Schedule: "0 9 * * 1", As: "role:admin"},
		Steps:   []appspec.WorkflowStepSpec{{ID: "note", Type: appspec.StepNotify, To: "role:admin", Message: "hello"}},
	}}}
	wf.Bind(spec)
	store := job.NewMemory()
	jr := wireJobs(wf, store, &now)
	jr.Bind(spec)
	if err := store.UpsertSchedule(context.Background(), job.Schedule{
		App: "app", Job: "weekly", OrgID: "org",
		NextRunAt: time.Date(2026, 12, 7, 9, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatal(err)
	}
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := wf.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, err := wf.Runs(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	if len(runs) != 1 || runs[0].Status != RunSucceeded || runs[0].Workflow != "weekly" {
		t.Fatalf("runs %+v", runs)
	}
	jobRuns, err := jr.Runs(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	if len(jobRuns) != 1 || jobRuns[0].Status != job.RunSucceeded {
		t.Fatalf("job runs %+v", jobRuns)
	}
}

func TestPersistentJobStepWaitsUntilReleaseEdge(t *testing.T) {
	now := time.Date(2026, 12, 7, 8, 0, 0, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"m1"}, nil }
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "reminder",
		Trigger: appspec.WorkflowTriggerSpec{Command: "submitRequest"},
		Flow: appspec.WorkflowFlowSpec{Edges: []appspec.WorkflowEdgeSpec{
			{From: appspec.TriggerNode, To: "remind", Input: appspec.EdgeJobRun},
			{From: appspec.TriggerNode, To: "wait"},
			{From: "wait", To: "remind", Input: appspec.EdgeJobRelease},
			{From: "wait", To: "done"},
		}},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "remind", Type: appspec.StepJob, Schedule: "0 9 * * 1-5", Persist: true, To: "role:admin", Message: "Still waiting"},
			{ID: "wait", Type: appspec.StepHold, Command: "approveRequest"},
			{ID: "done", Type: appspec.StepNotify, To: "role:admin", Message: "ok"},
		},
	}}}
	wf.Bind(spec)
	store := job.NewMemory()
	jr := wireJobs(wf, store, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-1"},
	})
	for i := 0; i < 6; i++ {
		if err := wf.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	runs, _ := wf.Runs(context.Background(), "org")
	if len(runs) != 1 || runs[0].Status != RunWaiting {
		t.Fatalf("before release %+v", runs)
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
	updated, steps, err := wf.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Status != RunSucceeded {
		t.Fatalf("after release %s %s", updated.Status, updated.Error)
	}
	for _, st := range steps {
		if st.Key == "remind" && st.Status != StepSucceeded {
			t.Fatalf("remind %s", st.Status)
		}
	}
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "remind", "org", runs[0].ID, "remind"); err != nil || ok {
		t.Fatalf("schedule still armed ok=%v err=%v", ok, err)
	}
}
