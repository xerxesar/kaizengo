package job

import (
	"context"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
)

type fakeInvoke struct{ n int }

func (f *fakeInvoke) Invoke(context.Context, string, string, string, bool, map[string]any) (any, error) {
	f.n++
	return map[string]any{"ok": true}, nil
}

func testRuntime(t *testing.T, now time.Time) (*Runtime, *MemoryStore, *fakeInvoke) {
	t.Helper()
	store := NewMemory()
	inv := &fakeInvoke{}
	rt := New(store, inv)
	rt.SetClock(func() time.Time { return now })
	rt.SetOrgs(func(context.Context) ([]string, error) { return []string{"org"}, nil })
	rt.SetUsers(func(context.Context, string, string) ([]string, error) { return []string{"manager"}, nil })
	rt.Bind(appspec.AppSpec{
		Name: "procure",
		Jobs: []appspec.JobSpec{{
			Name: "nudge", Schedule: "0 * * * *", As: "role:manager", Command: "sendDigest",
		}},
	})
	return rt, store, inv
}

func TestTickOnTimeInvokes(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 30, 0, time.UTC)
	rt, store, inv := testRuntime(t, now)
	if err := store.UpsertSchedule(context.Background(), Schedule{
		App: "procure", Job: "nudge", OrgID: "org", NextRunAt: time.Date(2026, 12, 4, 12, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatal(err)
	}
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if inv.n != 1 {
		t.Fatalf("invokes = %d", inv.n)
	}
	runs, err := store.ListRuns(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	if len(runs) != 1 || runs[0].Status != RunSucceeded {
		t.Fatalf("runs %+v", runs)
	}
	row, ok, err := store.GetSchedule(context.Background(), "procure", "nudge", "org", "", "")
	if err != nil || !ok {
		t.Fatal(err, ok)
	}
	want := time.Date(2026, 12, 4, 13, 0, 0, 0, time.UTC)
	if !row.NextRunAt.Equal(want) {
		t.Fatalf("next = %s", row.NextRunAt)
	}
}

func TestTickMissedDoesNotInvoke(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 30, 0, 0, time.UTC)
	rt, store, inv := testRuntime(t, now)
	if err := store.UpsertSchedule(context.Background(), Schedule{
		App: "procure", Job: "nudge", OrgID: "org", NextRunAt: time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatal(err)
	}
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if inv.n != 0 {
		t.Fatalf("invokes = %d", inv.n)
	}
	runs, err := store.ListRuns(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	if len(runs) != 3 {
		t.Fatalf("missed = %d", len(runs))
	}
	for _, run := range runs {
		if run.Status != RunFailed || run.Error != MissedMessage {
			t.Fatalf("run %+v", run)
		}
	}
	row, ok, err := store.GetSchedule(context.Background(), "procure", "nudge", "org", "", "")
	if err != nil || !ok {
		t.Fatal(err, ok)
	}
	if !row.NextRunAt.Equal(time.Date(2026, 12, 4, 13, 0, 0, 0, time.UTC)) {
		t.Fatalf("next = %s", row.NextRunAt)
	}

	manual, err := rt.RunNow(context.Background(), "org", "user", "procure", "nudge")
	if err != nil {
		t.Fatal(err)
	}
	if !manual.Manual || manual.Status != RunSucceeded || manual.UserID != "user" {
		t.Fatalf("manual %+v", manual)
	}
	if inv.n != 1 {
		t.Fatalf("invokes after manual = %d", inv.n)
	}
	again, _, err := store.GetSchedule(context.Background(), "procure", "nudge", "org", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if !again.NextRunAt.Equal(row.NextRunAt) {
		t.Fatal("manual run moved the schedule")
	}
	left, err := store.ListRuns(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	failed := 0
	for _, run := range left {
		if run.Error == MissedMessage {
			failed++
		}
	}
	if failed != 3 {
		t.Fatalf("failed rows = %d", failed)
	}
}

func TestTickCapsMissedRuns(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 30, 0, time.UTC)
	store := NewMemory()
	inv := &fakeInvoke{}
	rt := New(store, inv)
	rt.SetClock(func() time.Time { return now })
	rt.SetOrgs(func(context.Context) ([]string, error) { return []string{"org"}, nil })
	rt.SetUsers(func(context.Context, string, string) ([]string, error) { return []string{"manager"}, nil })
	rt.Bind(appspec.AppSpec{
		Name: "procure",
		Jobs: []appspec.JobSpec{{
			Name: "pulse", Schedule: "* * * * *", As: "role:manager", Command: "ping",
		}},
	})
	if err := store.UpsertSchedule(context.Background(), Schedule{
		App: "procure", Job: "pulse", OrgID: "org", NextRunAt: now.Add(-100 * time.Minute).Truncate(time.Minute),
	}); err != nil {
		t.Fatal(err)
	}
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, err := store.ListRuns(context.Background(), "org")
	if err != nil {
		t.Fatal(err)
	}
	failed := 0
	for _, run := range runs {
		if run.Error == MissedMessage {
			failed++
		}
	}
	if failed != MissedCap {
		t.Fatalf("missed = %d", failed)
	}
	if inv.n != 1 {
		t.Fatalf("on-time invokes = %d", inv.n)
	}
	row, ok, err := store.GetSchedule(context.Background(), "procure", "pulse", "org", "", "")
	if err != nil || !ok {
		t.Fatal(err, ok)
	}
	if !row.NextRunAt.After(now) {
		t.Fatalf("next %s is not in the future", row.NextRunAt)
	}
}

func TestFirstSightDoesNotBackfill(t *testing.T) {
	now := time.Date(2026, 12, 4, 12, 0, 30, 0, time.UTC)
	rt, store, inv := testRuntime(t, now)
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if inv.n != 0 {
		t.Fatalf("invokes = %d", inv.n)
	}
	row, ok, err := store.GetSchedule(context.Background(), "procure", "nudge", "org", "", "")
	if err != nil || !ok {
		t.Fatal(err, ok)
	}
	if !row.NextRunAt.After(now) {
		t.Fatalf("next = %s", row.NextRunAt)
	}
}
