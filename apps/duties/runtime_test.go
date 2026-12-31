package duties

import (
	"context"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/workflow"
	"kaizengo/internal/runtime/engine"
)

type notifyCall struct {
	orgID, audience, message, runID, stepKey, level string
	sendMail                                        bool
}

type resumeCall struct {
	orgID, runID, stepKey string
	approved              bool
	output                map[string]any
}

type hookRecorder struct {
	notifies    []notifyCall
	resumes     []resumeCall
	started     []string
	resumesFunc func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error
}

func (h *hookRecorder) hooks() Hooks {
	return Hooks{
		Notify: func(_ context.Context, orgID, audience, message, runID, stepKey, level string, sendMail bool) error {
			h.notifies = append(h.notifies, notifyCall{orgID, audience, message, runID, stepKey, level, sendMail})
			return nil
		},
		StartWorkflow: func(_ context.Context, _, _, app, name string, _ map[string]any) (string, error) {
			h.started = append(h.started, app+"."+name)
			return "wf-run", nil
		},
		ResumeWorkflow: func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
			h.resumes = append(h.resumes, resumeCall{orgID, runID, stepKey, approved, output})
			if h.resumesFunc != nil {
				return h.resumesFunc(ctx, orgID, runID, stepKey, approved, output)
			}
			return nil
		},
	}
}

func inlineDutyStep() appspec.WorkflowStepSpec {
	return appspec.WorkflowStepSpec{
		ID:   "qc",
		Type: appspec.StepDuty,
		Name: "Inventory QC",
		Escalation: &appspec.DutyEscalationSpec{
			AfterMinutes: 30, RepeatMinutes: 15, Max: 2,
			To: "role:manager", Level: "warning",
		},
		OnRequest: []appspec.DutyActionSpec{
			{Action: "notify", To: "role:approver", Message: "please review"},
		},
		OnEscalate: []appspec.DutyActionSpec{
			{Action: "notify", To: "role:admin", Message: "overdue", Level: "critical"},
		},
		OnApprove: []appspec.DutyActionSpec{
			{Action: "notify", To: "role:requester", Message: "approved"},
		},
	}
}

func openReq(rt *Runtime, step appspec.WorkflowStepSpec, runID, stepKey string) (map[string]any, error) {
	return rt.OpenDutyStep(context.Background(), workflow.DutyStepRequest{
		OrgID: "org", UserID: "requester", App: "procure", Workflow: "purchaseApproval",
		RunID: runID, StepKey: stepKey, Step: step,
		Model: "purchase_request", RecordID: "pr-1", StatusField: "status", TargetStatus: "inprogress",
	})
}

func TestOpenDutyStepCreatesRequestAndFiresRequestTrigger(t *testing.T) {
	now := time.Date(2026, 12, 20, 8, 0, 0, 0, time.UTC)
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	rt.SetClock(func() time.Time { return now })

	out, err := openReq(rt, inlineDutyStep(), "run-1", "qc")
	if err != nil {
		t.Fatal(err)
	}
	id, _ := out["requestId"].(string)
	if id == "" || out["duty"] != "Inventory QC" {
		t.Fatalf("output %+v", out)
	}
	rec, err := store.Get(context.Background(), "org", "duty_request", id)
	if err != nil {
		t.Fatal(err)
	}
	if rec["status"] != "pending" || rec["kind"] != "approval" || rec["name"] != "Inventory QC" || rec["targetStatus"] != "inprogress" {
		t.Fatalf("request %+v", rec)
	}
	if rec["nextEscalationAt"] != now.Add(30*time.Minute).Format(time.RFC3339) {
		t.Fatalf("next escalation %v", rec["nextEscalationAt"])
	}
	if len(h.notifies) != 1 || h.notifies[0].audience != "role:approver" || h.notifies[0].message != "please review" {
		t.Fatalf("notifies %+v", h.notifies)
	}
	if h.notifies[0].runID != "run-1" || h.notifies[0].stepKey != "qc" {
		t.Fatalf("notify links %+v", h.notifies[0])
	}
}

func TestDecideDutyFiresTriggerAndResumesWorkflow(t *testing.T) {
	now := time.Date(2026, 12, 20, 8, 0, 0, 0, time.UTC)
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	rt.SetClock(func() time.Time { return now })

	out, err := openReq(rt, inlineDutyStep(), "run-1", "qc")
	if err != nil {
		t.Fatal(err)
	}
	h.notifies = nil
	rec, err := rt.Decide(context.Background(), "org", "approver", out["requestId"].(string), "approved", "looks good")
	if err != nil {
		t.Fatal(err)
	}
	if rec["status"] != "approved" || rec["decidedBy"] != "approver" || rec["comment"] != "looks good" {
		t.Fatalf("request %+v", rec)
	}
	if len(h.notifies) != 1 || h.notifies[0].audience != "role:requester" || h.notifies[0].message != "approved" {
		t.Fatalf("notifies %+v", h.notifies)
	}
	if len(h.resumes) != 1 || !h.resumes[0].approved || h.resumes[0].runID != "run-1" || h.resumes[0].stepKey != "qc" {
		t.Fatalf("resumes %+v", h.resumes)
	}
	if _, err := rt.Decide(context.Background(), "org", "approver", out["requestId"].(string), "approved", ""); err == nil {
		t.Fatal("expected second decision to fail")
	}
}

func TestRejectCancelsSiblingDutiesOnSameRun(t *testing.T) {
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	step := appspec.WorkflowStepSpec{ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC"}
	first, err := openReq(rt, step, "run-1", "qc-1")
	if err != nil {
		t.Fatal(err)
	}
	second, err := openReq(rt, step, "run-1", "qc-2")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rt.Decide(context.Background(), "org", "approver", first["requestId"].(string), "rejected", "not enough stock"); err != nil {
		t.Fatal(err)
	}
	other, err := store.Get(context.Background(), "org", "duty_request", second["requestId"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if other["status"] != "cancelled" {
		t.Fatalf("sibling status %v", other["status"])
	}
	if len(h.resumes) != 1 || h.resumes[0].approved {
		t.Fatalf("resumes %+v", h.resumes)
	}
}

func TestEscalationRepeatsAndStopsAtMax(t *testing.T) {
	now := time.Date(2026, 12, 20, 8, 0, 0, 0, time.UTC)
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	rt.SetClock(func() time.Time { return now })

	out, err := openReq(rt, inlineDutyStep(), "run-1", "qc")
	if err != nil {
		t.Fatal(err)
	}
	id := out["requestId"].(string)
	h.notifies = nil

	if err := rt.Escalate(context.Background(), now.Add(29*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if len(h.notifies) != 0 {
		t.Fatalf("escalated early %+v", h.notifies)
	}

	first := now.Add(30 * time.Minute)
	if err := rt.Escalate(context.Background(), first); err != nil {
		t.Fatal(err)
	}
	if len(h.notifies) != 1 || h.notifies[0].audience != "role:admin" || h.notifies[0].level != "critical" {
		t.Fatalf("first escalation %+v", h.notifies)
	}
	rec, _ := store.Get(context.Background(), "org", "duty_request", id)
	if recInt(rec, "escalationCount") != 1 {
		t.Fatalf("count %v", rec["escalationCount"])
	}
	if rec["nextEscalationAt"] != first.Add(15*time.Minute).Format(time.RFC3339) {
		t.Fatalf("next %v", rec["nextEscalationAt"])
	}

	second := first.Add(15 * time.Minute)
	if err := rt.Escalate(context.Background(), second); err != nil {
		t.Fatal(err)
	}
	if len(h.notifies) != 2 {
		t.Fatalf("second escalation %+v", h.notifies)
	}
	rec, _ = store.Get(context.Background(), "org", "duty_request", id)
	if recInt(rec, "escalationCount") != 2 || rec["nextEscalationAt"] != "" {
		t.Fatalf("after max %+v", rec)
	}

	if err := rt.Escalate(context.Background(), second.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if len(h.notifies) != 2 {
		t.Fatalf("escalated past max %+v", h.notifies)
	}
}

func TestEscalationFallbackNotifyUsesEscalateTo(t *testing.T) {
	now := time.Date(2026, 12, 20, 8, 0, 0, 0, time.UTC)
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	rt.SetClock(func() time.Time { return now })
	step := appspec.WorkflowStepSpec{
		ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC",
		Escalation: &appspec.DutyEscalationSpec{AfterMinutes: 5, To: "role:manager", Level: "warning"},
	}
	if _, err := openReq(rt, step, "run-1", "qc"); err != nil {
		t.Fatal(err)
	}
	h.notifies = nil
	if err := rt.Escalate(context.Background(), now.Add(5*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if len(h.notifies) != 1 || h.notifies[0].audience != "role:manager" || h.notifies[0].level != "warning" {
		t.Fatalf("notifies %+v", h.notifies)
	}
	if !strings.Contains(h.notifies[0].message, "Inventory QC") {
		t.Fatalf("message %q", h.notifies[0].message)
	}
}

func TestCheckTransitionBlocksPendingAndRequiresConfiguredDuty(t *testing.T) {
	store := NewMemoryStore()
	rt := New(store, Hooks{})
	ctx := context.Background()

	if _, err := store.Create(ctx, "org", "admin", "duty", map[string]any{
		"kind": "approval", "name": "Inventory QC", "targetApp": "inventory", "targetModel": "catalog_item",
		"targetStatus": "inprogress", "active": true,
	}); err != nil {
		t.Fatal(err)
	}
	ev := engine.LifecycleTransition{
		OrgID: "org", App: "inventory", Model: "catalog_item", RecordID: "item-1",
		Field: "status", From: "inprogress", To: "active",
	}
	if err := rt.CheckTransition(ctx, ev); err == nil || !strings.Contains(err.Error(), "Inventory QC") {
		t.Fatalf("expected required duty error, got %v", err)
	}
	// Terminal escape is allowed (reject/fail from a waiting status).
	evReject := ev
	evReject.To = "rejected"
	if err := rt.CheckTransition(ctx, evReject); err != nil {
		t.Fatalf("terminal escape: %v", err)
	}
	if _, err := store.Create(ctx, "org", "approver", "duty_request", map[string]any{
		"name": "Inventory QC", "dutyKey": "Inventory QC",
		"targetApp": "inventory", "targetModel": "catalog_item", "targetRecordId": "item-1",
		"targetStatus": "inprogress", "status": "approved",
	}); err != nil {
		t.Fatal(err)
	}
	if err := rt.CheckTransition(ctx, ev); err != nil {
		t.Fatalf("approved should pass: %v", err)
	}
	// A fresh pending request blocks again (second duty step).
	if _, err := store.Create(ctx, "org", "approver", "duty_request", map[string]any{
		"name": "Finance Review", "targetApp": "inventory", "targetModel": "catalog_item",
		"targetRecordId": "item-1", "targetStatus": "inprogress", "status": "pending",
	}); err != nil {
		t.Fatal(err)
	}
	if err := rt.CheckTransition(ctx, ev); err == nil || !strings.Contains(err.Error(), "pending") {
		t.Fatalf("expected pending error, got %v", err)
	}
}

func TestNamedDutyDefinitionSuppliesConfigAndTriggers(t *testing.T) {
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	ctx := context.Background()
	def, err := store.Create(ctx, "org", "admin", "duty", map[string]any{
		"kind": "approval", "name": "Inventory QC", "targetApp": "procure", "targetModel": "purchase_request",
		"targetStatus": "inprogress", "active": true,
		"escalateAfter": 10, "repeatEvery": 5, "maxEscalations": 3,
		"escalateTo": "role:manager", "escalateLevel": "warning",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Create(ctx, "org", "admin", "duty_trigger", map[string]any{
		"dutyId": def["id"], "event": "request", "action": "notify",
		"to": "role:approver", "message": "QC needed", "level": "normal",
	}); err != nil {
		t.Fatal(err)
	}
	step := appspec.WorkflowStepSpec{ID: "qc", Type: appspec.StepDuty, Duty: "Inventory QC"}
	out, err := openReq(rt, step, "run-1", "qc")
	if err != nil {
		t.Fatal(err)
	}
	rec, _ := store.Get(ctx, "org", "duty_request", out["requestId"].(string))
	if rec["dutyId"] != def["id"] || rec["name"] != "Inventory QC" {
		t.Fatalf("request %+v", rec)
	}
	if rec["targetStatus"] != "inprogress" {
		t.Fatalf("target status %v", rec["targetStatus"])
	}
	if len(h.notifies) != 1 || h.notifies[0].message != "QC needed" {
		t.Fatalf("notifies %+v", h.notifies)
	}
	if _, err := openReq(rt, appspec.WorkflowStepSpec{ID: "x", Type: appspec.StepDuty, Duty: "Missing"}, "run-2", "x"); err == nil {
		t.Fatal("expected missing duty error")
	}
}

type stubInvoke struct{ calls []string }

func (s *stubInvoke) Invoke(_ context.Context, ref, _, _ string, _ map[string]any) (any, error) {
	s.calls = append(s.calls, ref)
	return map[string]any{"id": "draft-1"}, nil
}

func TestWorkflowDutyStepApprovesAndResumes(t *testing.T) {
	store := NewMemoryStore()
	h := &hookRecorder{}
	appr := New(store, h.hooks())
	wfStore := workflow.NewMemoryStore()
	inv := &stubInvoke{}
	wf := workflow.New(wfStore, inv)
	wf.SetDutyGate(appr)
	h.resumesFunc = func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
		return wf.FinishDutyStep(ctx, orgID, runID, stepKey, approved, output)
	}
	spec := appspec.WorkflowSpec{
		Name:    "purchaseApproval",
		Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Record: appspec.WorkflowRecordSpec{
			Model: "purchase_request", StatusField: "status", Start: "inprogress",
			Done: "done", Fail: "failed", Reject: "rejected",
		},
		Steps: []appspec.WorkflowStepSpec{
			inlineDutyStep(),
			{ID: "invoice", Type: appspec.StepCommand, Command: "billing.createInvoiceDraft"},
		},
	}
	wf.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{spec}})
	ctx := context.Background()
	runID, err := wf.StartNamed(ctx, "org", "requester", "procure", "purchaseApproval", map[string]any{
		"id": "pr-1", "title": "Pumps", "amount": 10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := wf.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	run, steps, err := wf.Run(ctx, runID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != workflow.RunWaiting {
		t.Fatalf("run status %s steps %+v", run.Status, steps)
	}
	reqs, err := store.List(ctx, "org", "duty_request")
	if err != nil || len(reqs) != 1 || reqs[0]["status"] != "pending" {
		t.Fatalf("requests %+v err %v", reqs, err)
	}
	if reqs[0]["workflowRunId"] != runID || reqs[0]["stepKey"] != "qc" {
		t.Fatalf("request link %+v", reqs[0])
	}
	if _, err := appr.Decide(ctx, "org", "approver", fmtID(reqs[0]), "approved", "ok"); err != nil {
		t.Fatal(err)
	}
	if len(inv.calls) != 0 {
		t.Fatalf("command ran before workflow tick: %v", inv.calls)
	}
	if err := wf.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	run, _, err = wf.Run(ctx, runID)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != workflow.RunSucceeded {
		t.Fatalf("run status %s err %s", run.Status, run.Error)
	}
	if len(inv.calls) != 1 || inv.calls[0] != "billing.createInvoiceDraft" {
		t.Fatalf("calls %v", inv.calls)
	}
}

func TestWorkflowDutyStepRejectFailsRun(t *testing.T) {
	store := NewMemoryStore()
	appr := New(store, Hooks{})
	wf := workflow.New(workflow.NewMemoryStore(), &stubInvoke{})
	wf.SetDutyGate(appr)
	appr.hooks.ResumeWorkflow = func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
		return wf.FinishDutyStep(ctx, orgID, runID, stepKey, approved, output)
	}
	spec := appspec.WorkflowSpec{
		Name: "purchaseApproval", Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Record: appspec.WorkflowRecordSpec{Model: "purchase_request", StatusField: "status", Start: "inprogress", Fail: "failed", Reject: "rejected"},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC"},
			{ID: "invoice", Type: appspec.StepCommand, Command: "billing.createInvoiceDraft"},
		},
	}
	wf.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{spec}})
	ctx := context.Background()
	runID, _ := wf.StartNamed(ctx, "org", "requester", "procure", "purchaseApproval", map[string]any{"id": "pr-2"})
	_ = wf.Tick(ctx)
	reqs, _ := store.List(ctx, "org", "duty_request")
	if len(reqs) != 1 {
		t.Fatalf("requests %+v", reqs)
	}
	if _, err := appr.Decide(ctx, "org", "approver", fmtID(reqs[0]), "rejected", "no stock"); err != nil {
		t.Fatal(err)
	}
	run, steps, _ := wf.Run(ctx, runID)
	if run.Status != workflow.RunFailed || !strings.Contains(run.Error, "duty rejected") {
		t.Fatalf("run %+v", run)
	}
	for _, st := range steps {
		if st.Key == "qc" && st.Status != workflow.StepFailed {
			t.Fatalf("step %+v", st)
		}
	}
}

func TestWorkflowMultipleDutyStepsMustAllPass(t *testing.T) {
	store := NewMemoryStore()
	appr := New(store, Hooks{})
	wfStore := workflow.NewMemoryStore()
	inv := &stubInvoke{}
	wf := workflow.New(wfStore, inv)
	wf.SetDutyGate(appr)
	appr.hooks.ResumeWorkflow = func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
		return wf.FinishDutyStep(ctx, orgID, runID, stepKey, approved, output)
	}
	spec := appspec.WorkflowSpec{
		Name: "purchaseApproval", Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Record: appspec.WorkflowRecordSpec{Model: "purchase_request", StatusField: "status", Start: "inprogress"},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC"},
			{ID: "finance", Type: appspec.StepDuty, Name: "Finance Review"},
			{ID: "invoice", Type: appspec.StepCommand, Command: "billing.createInvoiceDraft"},
		},
	}
	wf.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{spec}})
	ctx := context.Background()
	runID, _ := wf.StartNamed(ctx, "org", "requester", "procure", "purchaseApproval", map[string]any{"id": "pr-3"})
	_ = wf.Tick(ctx)
	reqs, _ := store.List(ctx, "org", "duty_request")
	if len(reqs) != 1 || reqs[0]["name"] != "Inventory QC" {
		t.Fatalf("first request %+v", reqs)
	}
	if _, err := appr.Decide(ctx, "org", "approver", fmtID(reqs[0]), "approved", ""); err != nil {
		t.Fatal(err)
	}
	_ = wf.Tick(ctx)
	reqs, _ = store.List(ctx, "org", "duty_request")
	if len(reqs) != 2 || reqs[1]["name"] != "Finance Review" || reqs[1]["status"] != "pending" {
		t.Fatalf("second request %+v", reqs)
	}
	if err := appr.CheckTransition(ctx, engine.LifecycleTransition{
		OrgID: "org", App: "procure", Model: "purchase_request", RecordID: "pr-3",
		Field: "status", From: "inprogress", To: "done",
	}); err == nil || !strings.Contains(err.Error(), "Finance Review") {
		t.Fatalf("expected finance block, got %v", err)
	}
	if len(inv.calls) != 0 {
		t.Fatalf("command ran early: %v", inv.calls)
	}
	if _, err := appr.Decide(ctx, "org", "approver", fmtID(reqs[1]), "approved", ""); err != nil {
		t.Fatal(err)
	}
	_ = wf.Tick(ctx)
	run, _, _ := wf.Run(ctx, runID)
	if run.Status != workflow.RunSucceeded || len(inv.calls) != 1 {
		t.Fatalf("run %+v calls %v", run, inv.calls)
	}
}

func fmtID(rec engine.Record) string {
	return recString(rec, "id")
}

func TestWorkflowDismissCancelsPendingDuty(t *testing.T) {
	store := NewMemoryStore()
	appr := New(store, Hooks{})
	wf := workflow.New(workflow.NewMemoryStore(), &stubInvoke{})
	wf.SetDutyGate(appr)
	spec := appspec.WorkflowSpec{
		Name: "purchaseApproval", Trigger: appspec.WorkflowTriggerSpec{Command: "go"},
		Record: appspec.WorkflowRecordSpec{Model: "purchase_request", StatusField: "status", Start: "inprogress"},
		Steps: []appspec.WorkflowStepSpec{
			{ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC"},
		},
	}
	wf.Bind(appspec.AppSpec{Name: "procure", Workflows: []appspec.WorkflowSpec{spec}})
	ctx := context.Background()
	runID, _ := wf.StartNamed(ctx, "org", "requester", "procure", "purchaseApproval", map[string]any{"id": "pr-9"})
	_ = wf.Tick(ctx)
	reqs, _ := store.List(ctx, "org", "duty_request")
	if len(reqs) != 1 || reqs[0]["status"] != "pending" {
		t.Fatalf("requests %+v", reqs)
	}
	if _, err := wf.Dismiss(ctx, "org", runID); err != nil {
		t.Fatal(err)
	}
	reqs, _ = store.List(ctx, "org", "duty_request")
	if reqs[0]["status"] != "cancelled" {
		t.Fatalf("status after dismiss %v", reqs[0]["status"])
	}
}

func TestDutyTriggerCanStartWorkflow(t *testing.T) {
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	step := appspec.WorkflowStepSpec{
		ID: "qc", Type: appspec.StepDuty, Name: "Inventory QC",
		OnEscalate: []appspec.DutyActionSpec{
			{Action: "workflow", Workflow: "automation.notifyOverdue"},
		},
		Escalation: &appspec.DutyEscalationSpec{AfterMinutes: 1},
	}
	if _, err := openReq(rt, step, "run-1", "qc"); err != nil {
		t.Fatal(err)
	}
	if err := rt.Escalate(context.Background(), time.Now().Add(2*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if len(h.started) != 1 || h.started[0] != "automation.notifyOverdue" {
		t.Fatalf("started %v", h.started)
	}
}

func TestDutyKindFlowsIntoRequestAndConfig(t *testing.T) {
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	step := appspec.WorkflowStepSpec{
		ID: "quality", Type: appspec.StepDuty, DutyKind: "quality_control", Name: "Line QC",
	}
	out, err := openReq(rt, step, "run-qc", "quality")
	if err != nil {
		t.Fatal(err)
	}
	rec, err := store.Get(context.Background(), "org", "duty_request", out["requestId"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if rec["kind"] != "quality_control" || rec["name"] != "Line QC" {
		t.Fatalf("request %+v", rec)
	}
	cfg := configFromRequest(rec)
	if cfg.Kind != "quality_control" {
		t.Fatalf("config kind %q", cfg.Kind)
	}
}

func TestDecideDutyHandlerDecidesAndSurfacesErrors(t *testing.T) {
	host := module.NewHost(nil, nil)
	h := &hookRecorder{}
	store := NewMemoryStore()
	rt := New(store, h.hooks())
	host.Provide(ServiceName, rt)
	ctx := context.Background()
	out, err := openReq(rt, inlineDutyStep(), "run-1", "qc")
	if err != nil {
		t.Fatal(err)
	}
	hctx := engine.HandlerCtx{Context: ctx, OrgID: "org", UserID: "approver", Host: host}
	got, err := handleDecideDuty(hctx, map[string]any{
		"id": out["requestId"], "status": "approved", "comment": "via handler",
	})
	if err != nil {
		t.Fatal(err)
	}
	rec, ok := got.(engine.Record)
	if !ok || rec["status"] != "approved" || rec["decidedBy"] != "approver" {
		t.Fatalf("handler result rec=%v ok=%v", got, ok)
	}
	if len(h.resumes) != 1 || !h.resumes[0].approved {
		t.Fatalf("resumes %+v", h.resumes)
	}
	// Second decide must surface an error to the caller (not be swallowed).
	if _, err := handleDecideDuty(hctx, map[string]any{"id": out["requestId"], "status": "approved"}); err == nil {
		t.Fatal("expected already-decided error from handler")
	}
	if _, err := handleDecideDuty(hctx, map[string]any{"status": "approved"}); err == nil {
		t.Fatal("expected missing id error from handler")
	}
}
