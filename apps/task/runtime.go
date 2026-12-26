package task

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/workflow"
	"kaizengo/internal/runtime/engine"
)

// ServiceName is the host service provided by the task app.
const ServiceName = "platform.task"

// Hooks connect task side effects to notifications and workflows.
type Hooks struct {
	Notify         func(ctx context.Context, orgID, audience, message, runID, stepKey, level string, sendMail bool) error
	StartWorkflow  func(ctx context.Context, orgID, userID, app, name string, input map[string]any) (string, error)
	ResumeWorkflow func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error
}

// Escalation configures repeated overdue reminders for one pending task.
type Escalation struct {
	AfterMinutes  int    `json:"afterMinutes,omitempty"`
	RepeatMinutes int    `json:"repeatMinutes,omitempty"`
	Max           int    `json:"max,omitempty"`
	To            string `json:"to,omitempty"`
	Level         string `json:"level,omitempty"`
}

// Trigger is one configured side effect for a task event.
type Trigger struct {
	Event    string         `json:"event"`
	Action   string         `json:"action"`
	To       string         `json:"to,omitempty"`
	Message  string         `json:"message,omitempty"`
	Level    string         `json:"level,omitempty"`
	SendMail bool           `json:"sendMail,omitempty"`
	Workflow string         `json:"workflow,omitempty"`
	Args     map[string]any `json:"args,omitempty"`
}

// Config is the resolved task definition snapshotted onto a request.
type Config struct {
	Kind         string     `json:"kind,omitempty"`
	Name         string     `json:"name"`
	Key          string     `json:"key,omitempty"`
	TargetApp    string     `json:"targetApp,omitempty"`
	TargetModel  string     `json:"targetModel,omitempty"`
	TargetStatus string     `json:"targetStatus,omitempty"`
	StatusField  string     `json:"statusField,omitempty"`
	Escalation   Escalation `json:"escalation"`
	Triggers     []Trigger  `json:"triggers,omitempty"`
}

// Runtime owns task requests, escalation, decision side effects, and lifecycle gating.
type Runtime struct {
	store Store
	host  *module.Host
	hooks Hooks
	now   func() time.Time

	cancel context.CancelFunc
}

// New builds a task runtime over a store with explicit hooks.
func New(store Store, hooks Hooks) *Runtime {
	return &Runtime{store: store, hooks: hooks, now: time.Now}
}

// NewFromHost builds the production runtime wired to the workflow app.
func NewFromHost(host *module.Host) *Runtime {
	return New(modelStore{host: host}, Hooks{
		Notify: func(ctx context.Context, orgID, audience, message, runID, stepKey, level string, sendMail bool) error {
			wf, err := workflow.FromHost(host)
			if err != nil {
				return err
			}
			return wf.Deliver(ctx, orgID, audience, message, runID, stepKey, level, sendMail)
		},
		StartWorkflow: func(ctx context.Context, orgID, userID, app, name string, input map[string]any) (string, error) {
			wf, err := workflow.FromHost(host)
			if err != nil {
				return "", err
			}
			return wf.StartNamed(ctx, orgID, userID, app, name, input)
		},
		ResumeWorkflow: func(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
			wf, err := workflow.FromHost(host)
			if err != nil {
				return err
			}
			return wf.FinishTaskStep(ctx, orgID, runID, stepKey, approved, output)
		},
	})
}

// FromHost returns the runtime provided by the loaded task app.
func FromHost(host *module.Host) (*Runtime, error) {
	if host == nil {
		return nil, fmt.Errorf("host is nil")
	}
	raw, ok := host.Lookup(ServiceName)
	if !ok {
		return nil, fmt.Errorf("%s not registered", ServiceName)
	}
	rt, ok := raw.(*Runtime)
	if !ok || rt == nil {
		return nil, fmt.Errorf("%s has unexpected type %T", ServiceName, raw)
	}
	return rt, nil
}

// SetClock replaces the clock used for escalation scheduling. Tests use it.
func (rt *Runtime) SetClock(now func() time.Time) {
	rt.now = now
}

func (rt *Runtime) clock() time.Time {
	if rt.now != nil {
		return rt.now()
	}
	return time.Now()
}

// Start runs the escalation ticker.
func (rt *Runtime) Start() {
	ctx, cancel := context.WithCancel(context.Background())
	rt.cancel = cancel
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := rt.Tick(ctx); err != nil && rt.host != nil && rt.host.Log != nil {
					rt.host.Log.Warn("task escalation tick", "err", err)
				}
			}
		}
	}()
}

// Stop stops the escalation ticker.
func (rt *Runtime) Stop() {
	if rt.cancel != nil {
		rt.cancel()
	}
}

// Tick runs one escalation sweep at the runtime clock.
func (rt *Runtime) Tick(ctx context.Context) error {
	return rt.Escalate(ctx, rt.clock())
}

func recString(rec engine.Record, key string) string {
	v := rec[key]
	if v == nil {
		return ""
	}
	s := strings.TrimSpace(fmt.Sprint(v))
	if s == "<nil>" {
		return ""
	}
	return s
}

func recInt(rec engine.Record, key string) int {
	switch v := rec[key].(type) {
	case int:
		return v
	case int32:
		return int(v)
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		s := recString(rec, key)
		var n int
		if _, err := fmt.Sscanf(s, "%d", &n); err == nil {
			return n
		}
		return 0
	}
}

func recBool(rec engine.Record, key string, fallback bool) bool {
	raw, ok := rec[key]
	if !ok || raw == nil {
		return fallback
	}
	switch v := raw.(type) {
	case bool:
		return v
	case string:
		s := strings.ToLower(strings.TrimSpace(v))
		if s == "false" || s == "0" {
			return false
		}
		if s == "true" || s == "1" {
			return true
		}
	}
	return fallback
}

func parseTimeValue(v any) time.Time {
	switch t := v.(type) {
	case time.Time:
		return t
	case string:
		s := strings.TrimSpace(t)
		if s == "" || s == "<nil>" {
			return time.Time{}
		}
		parsed, err := time.Parse(time.RFC3339, s)
		if err == nil {
			return parsed
		}
	}
	return time.Time{}
}

func configFromStep(step appspec.WorkflowStepSpec) Config {
	name := strings.TrimSpace(step.Name)
	kind := strings.ToLower(strings.TrimSpace(step.TaskKind))
	if kind == "" {
		kind = "approval"
	}
	cfg := Config{Kind: kind, Name: name, Key: name}
	if e := step.Escalation; e != nil {
		cfg.Escalation = Escalation{
			AfterMinutes: e.AfterMinutes, RepeatMinutes: e.RepeatMinutes,
			Max: e.Max, To: strings.TrimSpace(e.To), Level: strings.ToLower(strings.TrimSpace(e.Level)),
		}
	}
	add := func(event string, actions []appspec.TaskActionSpec) {
		for _, a := range actions {
			action := strings.ToLower(strings.TrimSpace(a.Action))
			if action == "" {
				action = "notify"
			}
			cfg.Triggers = append(cfg.Triggers, Trigger{
				Event: event, Action: action, To: strings.TrimSpace(a.To),
				Message: strings.TrimSpace(a.Message), Level: strings.ToLower(strings.TrimSpace(a.Level)),
				SendMail: a.SendMail, Workflow: strings.TrimSpace(a.Workflow), Args: a.Args,
			})
		}
	}
	add("request", step.OnRequest)
	add("escalate", step.OnEscalate)
	add("approve", step.OnApprove)
	add("reject", step.OnReject)
	return cfg
}

func configFromTask(rec engine.Record, triggerRows []engine.Record) Config {
	name := recString(rec, "name")
	kind := strings.ToLower(recString(rec, "kind"))
	if kind == "" {
		kind = "approval"
	}
	cfg := Config{
		Kind: kind, Name: name, Key: name,
		TargetApp: recString(rec, "targetApp"), TargetModel: recString(rec, "targetModel"),
		TargetStatus: recString(rec, "targetStatus"),
		StatusField:  recString(rec, "statusField"),
		Escalation: Escalation{
			AfterMinutes: recInt(rec, "escalateAfter"), RepeatMinutes: recInt(rec, "repeatEvery"),
			Max: recInt(rec, "maxEscalations"), To: recString(rec, "escalateTo"),
			Level: strings.ToLower(recString(rec, "escalateLevel")),
		},
	}
	taskID := recString(rec, "id")
	for _, row := range triggerRows {
		if taskID != "" && recString(row, "taskId") != taskID {
			continue
		}
		event := strings.ToLower(recString(row, "event"))
		if event == "" {
			event = "escalate"
		}
		action := strings.ToLower(recString(row, "action"))
		if action == "" {
			action = "notify"
		}
		cfg.Triggers = append(cfg.Triggers, Trigger{
			Event: event, Action: action, To: recString(row, "to"),
			Message: recString(row, "message"), Level: strings.ToLower(recString(row, "level")),
			SendMail: recBool(row, "sendMail", false), Workflow: recString(row, "workflow"),
		})
	}
	return cfg
}

func configFromRequest(rec engine.Record) Config {
	var cfg Config
	if raw := recString(rec, "config"); raw != "" {
		_ = json.Unmarshal([]byte(raw), &cfg)
	}
	if cfg.Name == "" {
		cfg.Name = recString(rec, "name")
	}
	if cfg.Key == "" {
		cfg.Key = cfg.Name
	}
	if cfg.Kind == "" {
		cfg.Kind = strings.ToLower(recString(rec, "kind"))
	}
	if cfg.Kind == "" {
		cfg.Kind = "approval"
	}
	return cfg
}

func (rt *Runtime) resolveStepConfig(ctx context.Context, req workflow.TaskStepRequest) (Config, string, string, error) {
	ref := strings.TrimSpace(req.Step.Task)
	if ref == "" {
		cfg := configFromStep(req.Step)
		if cfg.Name == "" {
			return Config{}, "", "", fmt.Errorf("task step %s: name is required", req.StepKey)
		}
		return cfg, "", "", nil
	}
	rows, err := rt.store.List(ctx, req.OrgID, "task")
	if err != nil {
		return Config{}, "", "", err
	}
	var found engine.Record
	for _, row := range rows {
		if strings.EqualFold(recString(row, "id"), ref) || strings.EqualFold(recString(row, "name"), ref) {
			found = row
			break
		}
	}
	if found == nil {
		return Config{}, "", "", fmt.Errorf("task %q not found", ref)
	}
	if !recBool(found, "active", true) {
		return Config{}, "", "", fmt.Errorf("task %q is inactive", ref)
	}
	triggerRows, err := rt.store.List(ctx, req.OrgID, "task_trigger")
	if err != nil {
		return Config{}, "", "", err
	}
	cfg := configFromTask(found, triggerRows)
	if cfg.StatusField == "" {
		cfg.StatusField = "status"
	}
	return cfg, recString(found, "id"), cfg.StatusField, nil
}

// OpenTaskStep creates a pending task request and fires request triggers.
func (rt *Runtime) OpenTaskStep(ctx context.Context, req workflow.TaskStepRequest) (map[string]any, error) {
	cfg, taskID, defStatusField, err := rt.resolveStepConfig(ctx, req)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.RecordID) == "" {
		return nil, fmt.Errorf("task step %s: workflow record id is required", req.StepKey)
	}
	if cfg.TargetApp != "" && !strings.EqualFold(cfg.TargetApp, req.App) {
		return nil, fmt.Errorf("task %q targets app %q, not %q", cfg.Name, cfg.TargetApp, req.App)
	}
	if cfg.TargetModel != "" && !strings.EqualFold(cfg.TargetModel, req.Model) {
		return nil, fmt.Errorf("task %q targets model %q, not %q", cfg.Name, cfg.TargetModel, req.Model)
	}
	targetStatus := cfg.TargetStatus
	if targetStatus == "" {
		targetStatus = strings.TrimSpace(req.TargetStatus)
	}
	statusField := cfg.StatusField
	if statusField == "" {
		statusField = strings.TrimSpace(req.StatusField)
	}
	if statusField == "" {
		statusField = defStatusField
	}
	if statusField == "" {
		statusField = "status"
	}
	now := rt.clock()
	nextEscalation := ""
	if cfg.Escalation.AfterMinutes > 0 {
		nextEscalation = now.Add(time.Duration(cfg.Escalation.AfterMinutes) * time.Minute).Format(time.RFC3339)
	}
	rawConfig, err := json.Marshal(cfg)
	if err != nil {
		return nil, err
	}
	fields := map[string]any{
		"kind":             cfg.Kind,
		"name":             cfg.Name,
		"taskKey":          cfg.Key,
		"targetApp":        req.App,
		"targetModel":      req.Model,
		"targetRecordId":   req.RecordID,
		"targetStatus":     targetStatus,
		"statusField":      statusField,
		"status":           "pending",
		"workflowRunId":    req.RunID,
		"stepKey":          req.StepKey,
		"requestedBy":      req.UserID,
		"escalationCount":  0,
		"nextEscalationAt": nextEscalation,
		"config":           string(rawConfig),
	}
	if taskID != "" {
		fields["taskId"] = taskID
	}
	created, err := rt.store.Create(ctx, req.OrgID, req.UserID, "task_request", fields)
	if err != nil {
		return nil, err
	}
	if err := rt.fireEvent(ctx, req.OrgID, req.UserID, created, cfg, "request"); err != nil {
		_, _ = rt.store.Update(ctx, req.OrgID, "task_request", recString(created, "id"), map[string]any{
			"status": "cancelled", "nextEscalationAt": "",
		})
		return nil, err
	}
	return map[string]any{
		"requestId": recString(created, "id"),
		"task":      cfg.Name,
		"status":    "pending",
	}, nil
}

// Decide updates one pending request directly and runs decision side effects.
// The GraphQL decideTask patch command updates the row and hooks call AfterDecision.
func (rt *Runtime) Decide(ctx context.Context, orgID, userID, requestID, status, comment string) (engine.Record, error) {
	rec, err := rt.store.Get(ctx, orgID, "task_request", requestID)
	if err != nil {
		return nil, err
	}
	if recString(rec, "status") != "pending" {
		return nil, fmt.Errorf("task request is already %s", recString(rec, "status"))
	}
	status = normalizeDecision(status)
	if status == "" {
		return nil, fmt.Errorf("task decision must be approved or rejected")
	}
	now := rt.clock().UTC().Format(time.RFC3339)
	fields := map[string]any{
		"status": status, "decidedBy": userID, "decidedAt": now, "nextEscalationAt": "",
	}
	if strings.TrimSpace(comment) != "" {
		fields["comment"] = strings.TrimSpace(comment)
	}
	updated, err := rt.store.Update(ctx, orgID, "task_request", requestID, fields)
	if err != nil {
		return nil, err
	}
	if err := rt.AfterDecision(ctx, orgID, updated); err != nil {
		return updated, err
	}
	return updated, nil
}

func normalizeDecision(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "approved", "approve":
		return "approved"
	case "rejected", "reject":
		return "rejected"
	default:
		return ""
	}
}

// AfterDecision runs triggers, cancels sibling requests on rejection, and resumes the workflow step.
func (rt *Runtime) AfterDecision(ctx context.Context, orgID string, rec engine.Record) error {
	status := normalizeDecision(recString(rec, "status"))
	if status == "" {
		return fmt.Errorf("task request status is %q", recString(rec, "status"))
	}
	cfg := configFromRequest(rec)
	userID := recString(rec, "decidedBy")
	if userID == "" {
		userID = recString(rec, "requestedBy")
	}
	var firstErr error
	event := "approve"
	if status == "rejected" {
		event = "reject"
	}
	if err := rt.fireEvent(ctx, orgID, userID, rec, cfg, event); err != nil && firstErr == nil {
		firstErr = err
	}
	if status == "rejected" {
		if err := rt.cancelRunExcept(ctx, orgID, recString(rec, "workflowRunId"), recString(rec, "id")); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	runID := recString(rec, "workflowRunId")
	stepKey := recString(rec, "stepKey")
	if runID != "" && stepKey != "" && rt.hooks.ResumeWorkflow != nil {
		msg := recString(rec, "comment")
		if msg == "" {
			msg = cfg.Name
		}
		output := map[string]any{
			"requestId": recString(rec, "id"),
			"task":      cfg.Name,
			"status":    status,
			"message":   msg,
		}
		if err := rt.hooks.ResumeWorkflow(ctx, orgID, runID, stepKey, status == "approved", output); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

// CancelTaskRun cancels pending requests attached to one workflow run.
func (rt *Runtime) CancelTaskRun(ctx context.Context, orgID, runID string) error {
	return rt.cancelRunExcept(ctx, orgID, runID, "")
}

func (rt *Runtime) cancelRunExcept(ctx context.Context, orgID, runID, exceptID string) error {
	runID = strings.TrimSpace(runID)
	if runID == "" {
		return nil
	}
	rows, err := rt.store.List(ctx, orgID, "task_request")
	if err != nil {
		return err
	}
	for _, row := range rows {
		if recString(row, "workflowRunId") != runID || recString(row, "status") != "pending" {
			continue
		}
		if exceptID != "" && recString(row, "id") == exceptID {
			continue
		}
		if _, err := rt.store.Update(ctx, orgID, "task_request", recString(row, "id"), map[string]any{
			"status": "cancelled", "nextEscalationAt": "",
		}); err != nil {
			return err
		}
	}
	return nil
}

func triggersForEvent(cfg Config, event string) []Trigger {
	var out []Trigger
	for _, tr := range cfg.Triggers {
		e := strings.ToLower(strings.TrimSpace(tr.Event))
		if e == "" {
			e = "escalate"
		}
		if e == event {
			out = append(out, tr)
		}
	}
	if event == "escalate" && len(out) == 0 && strings.TrimSpace(cfg.Escalation.To) != "" {
		out = append(out, Trigger{
			Event: "escalate", Action: "notify", To: cfg.Escalation.To, Level: cfg.Escalation.Level,
		})
	}
	return out
}

func defaultMessage(cfg Config, rec engine.Record, event string) string {
	subject := strings.TrimSpace(cfg.Name)
	if subject == "" {
		subject = "task"
	}
	target := strings.TrimSpace(recString(rec, "targetModel"))
	if id := recString(rec, "targetRecordId"); id != "" {
		if target != "" {
			target += "/"
		}
		target += id
	}
	switch event {
	case "request":
		return fmt.Sprintf("Task %s requested%s", subject, targetSuffix(target))
	case "escalate":
		return fmt.Sprintf("Task %s escalated%s", subject, targetSuffix(target))
	case "approve":
		return fmt.Sprintf("Task %s approved%s", subject, targetSuffix(target))
	case "reject":
		return fmt.Sprintf("Task %s rejected%s", subject, targetSuffix(target))
	default:
		return fmt.Sprintf("Task %s %s", subject, event)
	}
}

func targetSuffix(target string) string {
	if target == "" {
		return ""
	}
	return " for " + target
}

func (rt *Runtime) fireEvent(ctx context.Context, orgID, userID string, rec engine.Record, cfg Config, event string) error {
	for _, tr := range triggersForEvent(cfg, event) {
		if err := rt.runAction(ctx, orgID, userID, rec, cfg, event, tr); err != nil {
			return err
		}
	}
	return nil
}

func (rt *Runtime) runAction(ctx context.Context, orgID, userID string, rec engine.Record, cfg Config, event string, tr Trigger) error {
	action := strings.ToLower(strings.TrimSpace(tr.Action))
	if action == "" {
		action = "notify"
	}
	switch action {
	case "notify":
		if rt.hooks.Notify == nil {
			return fmt.Errorf("task notify hook is not configured")
		}
		to := strings.TrimSpace(tr.To)
		if to == "" {
			return fmt.Errorf("task %s trigger: notify to is required", event)
		}
		msg := strings.TrimSpace(tr.Message)
		if msg == "" {
			msg = defaultMessage(cfg, rec, event)
		}
		level := strings.ToLower(strings.TrimSpace(tr.Level))
		if level == "" && event == "escalate" {
			level = "warning"
		}
		return rt.hooks.Notify(ctx, orgID, to, msg, recString(rec, "workflowRunId"), recString(rec, "stepKey"), level, tr.SendMail)
	case "workflow":
		if rt.hooks.StartWorkflow == nil {
			return fmt.Errorf("task workflow hook is not configured")
		}
		ref := strings.TrimSpace(tr.Workflow)
		app, name, ok := strings.Cut(ref, ".")
		if !ok || strings.TrimSpace(app) == "" || strings.TrimSpace(name) == "" {
			return fmt.Errorf("task %s trigger: workflow must be app.workflow", event)
		}
		input := map[string]any{
			"taskRequestId":  recString(rec, "id"),
			"task":           cfg.Name,
			"event":          event,
			"targetApp":      recString(rec, "targetApp"),
			"targetModel":    recString(rec, "targetModel"),
			"targetRecordId": recString(rec, "targetRecordId"),
		}
		for k, v := range tr.Args {
			input[k] = v
		}
		_, err := rt.hooks.StartWorkflow(ctx, orgID, userID, strings.TrimSpace(app), strings.TrimSpace(name), input)
		return err
	default:
		return fmt.Errorf("unknown task action %q", tr.Action)
	}
}

// Escalate fires due escalation triggers and advances their schedule.
func (rt *Runtime) Escalate(ctx context.Context, now time.Time) error {
	rows, err := rt.store.ListAll(ctx, "task_request")
	if err != nil {
		return err
	}
	for _, rec := range rows {
		if recString(rec, "status") != "pending" {
			continue
		}
		cfg := configFromRequest(rec)
		if cfg.Escalation.AfterMinutes <= 0 {
			continue
		}
		due := parseTimeValue(rec["nextEscalationAt"])
		if due.IsZero() || now.Before(due) {
			continue
		}
		count := recInt(rec, "escalationCount")
		max := cfg.Escalation.Max
		if max > 0 && count >= max {
			if _, err := rt.store.Update(ctx, recString(rec, "orgId"), "task_request", recString(rec, "id"), map[string]any{
				"nextEscalationAt": "",
			}); err != nil {
				return err
			}
			continue
		}
		count++
		repeat := cfg.Escalation.RepeatMinutes
		if repeat <= 0 {
			repeat = cfg.Escalation.AfterMinutes
		}
		next := ""
		if max <= 0 || count < max {
			next = now.Add(time.Duration(repeat) * time.Minute).Format(time.RFC3339)
		}
		updated, err := rt.store.Update(ctx, recString(rec, "orgId"), "task_request", recString(rec, "id"), map[string]any{
			"escalationCount":  count,
			"lastEscalatedAt":  now.UTC().Format(time.RFC3339),
			"nextEscalationAt": next,
		})
		if err != nil {
			return err
		}
		userID := recString(updated, "requestedBy")
		if userID == "" {
			userID = "system"
		}
		if err := rt.fireEvent(ctx, recString(updated, "orgId"), userID, updated, cfg, "escalate"); err != nil {
			return err
		}
	}
	return nil
}

// CheckTransition blocks lifecycle transitions while a task is pending or a required task is not approved.
func (rt *Runtime) CheckTransition(ctx context.Context, ev engine.LifecycleTransition) error {
	if rt == nil || rt.store == nil {
		return nil
	}
	target := strings.ToLower(strings.TrimSpace(ev.To))
	switch target {
	case "rejected", "failed", "cancelled", "canceled", "dismissed":
		return nil
	}
	requests, err := rt.store.List(ctx, ev.OrgID, "task_request")
	if err != nil {
		return err
	}
	for _, rec := range requests {
		if recString(rec, "status") != "pending" {
			continue
		}
		if !strings.EqualFold(recString(rec, "targetApp"), ev.App) ||
			!strings.EqualFold(recString(rec, "targetModel"), ev.Model) ||
			recString(rec, "targetRecordId") != ev.RecordID {
			continue
		}
		name := recString(rec, "name")
		if name == "" {
			name = recString(rec, "id")
		}
		return fmt.Errorf("task %q is pending for %s/%s", name, ev.Model, ev.RecordID)
	}
	defs, err := rt.store.List(ctx, ev.OrgID, "task")
	if err != nil {
		return err
	}
	for _, def := range defs {
		if !recBool(def, "active", true) {
			continue
		}
		if !strings.EqualFold(recString(def, "targetApp"), ev.App) ||
			!strings.EqualFold(recString(def, "targetModel"), ev.Model) {
			continue
		}
		defStatus := recString(def, "targetStatus")
		if defStatus == "" || !strings.EqualFold(defStatus, ev.From) {
			continue
		}
		name := recString(def, "name")
		defID := recString(def, "id")
		approved := false
		for _, rec := range requests {
			if recString(rec, "status") != "approved" {
				continue
			}
			if !strings.EqualFold(recString(rec, "targetApp"), ev.App) ||
				!strings.EqualFold(recString(rec, "targetModel"), ev.Model) ||
				recString(rec, "targetRecordId") != ev.RecordID {
				continue
			}
			key := recString(rec, "taskKey")
			requestDefID := recString(rec, "taskId")
			if !strings.EqualFold(key, name) && (defID == "" || requestDefID != defID) {
				continue
			}
			if recStatus := recString(rec, "targetStatus"); recStatus != "" && !strings.EqualFold(recStatus, defStatus) {
				continue
			}
			approved = true
			break
		}
		if !approved {
			return fmt.Errorf("task %q is required before leaving %s=%s", name, ev.Field, ev.From)
		}
	}
	return nil
}
