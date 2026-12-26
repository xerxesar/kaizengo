package engine

import (
	"context"
	"errors"
	"testing"

	"kaizengo/internal/host/module"
)

func TestLifecycleGuardHookReceivesTransition(t *testing.T) {
	var got LifecycleTransition
	sentinel := errors.New("blocked")
	OnLifecycleTransition(func(ev LifecycleTransition) error {
		if ev.Model == "guard_test_model" {
			got = ev
			return sentinel
		}
		return nil
	})
	host := module.NewHost(nil, nil)
	ev := LifecycleTransition{
		Context: context.Background(), Host: host, OrgID: "org",
		App: "demo", Model: "guard_test_model", RecordID: "rec-1",
		Field: "status", From: "inprogress", To: "done", System: true,
	}
	if err := checkLifecycleGuards(ev); !errors.Is(err, sentinel) {
		t.Fatalf("guard error %v", err)
	}
	if got.From != "inprogress" || got.To != "done" || !got.System || got.RecordID != "rec-1" {
		t.Fatalf("event %+v", got)
	}
}
