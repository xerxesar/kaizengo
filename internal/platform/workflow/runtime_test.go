package workflow

import (
	"context"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/engine"
)

type fakeInvoke struct {
	calls []string
}

func (f *fakeInvoke) Invoke(_ context.Context, ref, _, _ string, args map[string]any) (any, error) {
	f.calls = append(f.calls, ref)
	if strings.HasSuffix(ref, "createReceiptDraft") {
		if args["fail"] == true {
			return nil, errReceipt
		}
		return map[string]any{"id": "receipt-1", "title": args["title"]}, nil
	}
	if strings.HasSuffix(ref, "createInvoiceDraft") {
		return map[string]any{"id": "invoice-1", "amount": args["amount"]}, nil
	}
	return map[string]any{"ok": true}, nil
}

var errReceipt = errString("receipt draft refused")

type errString string

func (e errString) Error() string { return string(e) }

func purchaseWorkflow() appspec.WorkflowSpec {
	return appspec.WorkflowSpec{
		Name:    "purchaseApproval",
		Trigger: appspec.WorkflowTriggerSpec{Command: "submitRequest"},
		Record: appspec.WorkflowRecordSpec{
			Model:       "purchase_request",
			StatusField: "status",
			RunField:    "workflowRunId",
			Start:       "approval",
		},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "notifyManagers", Type: appspec.StepNotify, To: "role:admin", Message: "Purchase request submitted", SendMail: true},
			{ID: "waitApproval", Type: appspec.StepHold, Command: "approveRequest"},
			{ID: "draftReceipt", Type: appspec.StepCommand, Command: "inventory.createReceiptDraft", Args: map[string]any{
				"requestId": "$.input.id", "title": "$.input.title", "fail": "$.input.failReceipt",
			}},
			{ID: "draftInvoice", Type: appspec.StepCommand, Command: "billing.createInvoiceDraft", Args: map[string]any{
				"requestId": "$.input.id", "title": "$.input.title", "amount": "$.input.amount",
			}},
		},
	}
}

func TestPurchaseApprovalSucceeds(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	rt.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{purchaseWorkflow()}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "user", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-1", "title": "paper", "amount": 10, "failReceipt": false},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, _ := rt.Runs(context.Background(), "org")
	if len(runs) != 1 || runs[0].Status != RunWaiting {
		t.Fatalf("status %v", runs)
	}
	links := LinksForRun(runs[0])
	if len(links) != 1 || links[0].ID != "pr-1" || links[0].Model != "purchase_request" {
		t.Fatalf("links %v", links)
	}
	notes, _ := rt.Notifications(context.Background(), "org")
	if len(notes) < 1 {
		t.Fatalf("notifications %+v", notes)
	}
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "user", App: "procure", Name: "approveRequest",
		Result: map[string]any{"id": "pr-1", "approved": true},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	run, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("run status %s", run.Status)
	}
	if len(steps) != 4 || steps[3].Status != StepSucceeded {
		t.Fatalf("steps %+v", steps)
	}
	if strings.Join(inv.calls, ",") != "inventory.createReceiptDraft,billing.createInvoiceDraft" {
		t.Fatalf("calls %v", inv.calls)
	}
}

func TestPurchaseStopsWhenReceiptFails(t *testing.T) {
	inv := &fakeInvoke{}
	rt := New(NewMemoryStore(), inv)
	rt.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{purchaseWorkflow()}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "user", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-2", "title": "paper", "amount": 10, "failReceipt": true},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	runs, _ := rt.Runs(context.Background(), "org")
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "user", App: "procure", Name: "approveRequest",
		Result: map[string]any{"id": "pr-2", "approved": true},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	run, steps, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunFailed {
		t.Fatalf("status %s err %s", run.Status, run.Error)
	}
	if steps[2].Status != StepFailed || steps[3].Status != StepPending {
		t.Fatalf("steps %+v", steps)
	}
	if strings.Join(inv.calls, ",") != "inventory.createReceiptDraft" {
		t.Fatalf("calls %v", inv.calls)
	}
	notes, _ := rt.Notifications(context.Background(), "org")
	var failed bool
	for _, n := range notes {
		if n.Kind == NoteFailure && strings.Contains(n.Message, "receipt draft refused") {
			failed = true
		}
	}
	if !failed {
		t.Fatalf("notifications %+v", notes)
	}
}

func TestAudienceFansOutToUsers(t *testing.T) {
	rt := New(NewMemoryStore(), &fakeInvoke{})
	rt.usersFor = func(_ context.Context, _, role string) ([]string, error) {
		if role != "admin" {
			t.Fatalf("role %s", role)
		}
		return []string{"m1", "m2"}, nil
	}
	rt.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{purchaseWorkflow()}})
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "submitRequest",
		Result: map[string]any{"id": "pr-3", "title": "paper", "amount": 10, "failReceipt": false},
	})
	if err := rt.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	for _, uid := range []string{"m1", "m2"} {
		notes, err := rt.store.ListForUser(context.Background(), "org", uid)
		if err != nil {
			t.Fatal(err)
		}
		if len(notes) != 1 {
			t.Fatalf("%s notes %+v", uid, notes)
		}
		mail, err := rt.store.ListMail(context.Background(), "org", uid)
		if err != nil {
			t.Fatal(err)
		}
		if len(mail) != 1 {
			t.Fatalf("%s mail %+v", uid, mail)
		}
	}
	runs, _ := rt.Runs(context.Background(), "org")
	rt.onCommand(context.Background(), engine.CommandDone{
		OrgID: "org", UserID: "buyer", App: "procure", Name: "approveRequest",
		Result: map[string]any{"id": "pr-3", "approved": true},
	})
	for i := 0; i < 6; i++ {
		if err := rt.Tick(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	run, _, err := rt.Run(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status %s", run.Status)
	}
}
