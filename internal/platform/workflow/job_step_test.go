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
		Notify: func(ctx context.Context, orgID, audience, message, workflowRunID, stepKey string) error {
			return wf.Deliver(ctx, orgID, audience, message, workflowRunID, stepKey)
		},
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
		Trigger: appspec.WorkflowTriggerSpec{Schedule: "0 9 * * 1", As: "role:manager"},
		Steps:   []appspec.WorkflowStepSpec{{ID: "note", Type: appspec.StepNotify, To: "role:manager", Message: "hello"}},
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

func TestPersistentJobStepWaitsUntilApproval(t *testing.T) {
	now := time.Date(2026, 12, 7, 8, 0, 0, 0, time.UTC)
	wf := New(NewMemoryStore(), &fakeInvoke{})
	wf.usersFor = func(context.Context, string, string) ([]string, error) { return []string{"m1"}, nil }
	spec := appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{{
		Name:    "approvalReminder",
		Trigger: appspec.WorkflowTriggerSpec{Command: "submitRequest"},
		Steps: []appspec.WorkflowStepSpec{{
			ID: "remind", Type: appspec.StepJob, Schedule: "0 9 * * 1-5", Persist: true,
			Signal: appspec.SignalApproval, Assignees: "role:manager",
			To: "role:manager", Message: "Still waiting",
		}},
	}}}
	wf.Bind(spec)
	store := job.NewMemory()
	jr := wireJobs(wf, store, &now)
	jr.Bind(spec)
	wf.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-1"},
	})
	if err := wf.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, _ := wf.Runs(context.Background(), "org")
	if len(runs) != 1 || runs[0].Status != RunWaiting {
		t.Fatalf("before fire %+v", runs)
	}
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if n, _ := jr.Runs(context.Background(), "org"); len(n) != 0 {
		t.Fatalf("fired early %+v", n)
	}
	now = time.Date(2026, 12, 7, 9, 0, 30, 0, time.UTC)
	if err := jr.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	jobRuns, err := jr.Runs(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	if len(jobRuns) != 1 || jobRuns[0].Status != job.RunSucceeded || jobRuns[0].StepKey != "remind" {
		t.Fatalf("job runs %+v", jobRuns)
	}
	run, _, err := wf.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunWaiting {
		t.Fatalf("status %s", run.Status)
	}
	if _, err := wf.Approve(context.Background(), "org", "m1", run.ID, "approved"); err != nil {
		t.Fatal(err)
	}
	updated, _, err := wf.Run(context.Background(), run.ID)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Status != RunSucceeded {
		t.Fatalf("after approve %s %s", updated.Status, updated.Error)
	}
	if _, ok, err := store.GetSchedule(context.Background(), "procure", "remind", "org", run.ID, "remind"); err != nil || ok {
		t.Fatalf("schedule still armed ok=%v err=%v", ok, err)
	}
}
