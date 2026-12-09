package job

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"

	"github.com/google/uuid"
)

const ServiceName = "platform.job"

// Invoker calls a command or query by app.name.
type Invoker interface {
	Invoke(ctx context.Context, ref, orgID, userID string, fromWorkflow bool, args map[string]any) (any, error)
}

// Hooks connect the scheduler to the workflow runner without an import cycle.
type Hooks struct {
	StartWorkflow func(ctx context.Context, orgID, userID, app, name string, input map[string]any) (string, error)
	Notify        func(ctx context.Context, orgID, audience, message, workflowRunID, stepKey, level string, sendMail bool) error
	PulseOut      func(ctx context.Context, workflowRunID, stepKey string) error
	StepDone      func(ctx context.Context, workflowRunID, stepKey string, ok bool, errText string) error
}

type engineInvoker struct {
	host *module.Host
}

func (e engineInvoker) Invoke(ctx context.Context, ref, orgID, userID string, fromWorkflow bool, args map[string]any) (any, error) {
	ctx = auth.WithPrincipal(ctx, &auth.Principal{UserID: userID, OrgID: orgID})
	return engine.Invoke(ctx, e.host, ref, engine.Call{OrgID: orgID, UserID: userID, FromWorkflow: fromWorkflow}, args)
}

type bound struct {
	app  string
	spec appspec.JobSpec
}

// Runtime schedules jobs and drains background runs.
type Runtime struct {
	store    Store
	invoke   Invoker
	host     *module.Host
	hooks    Hooks
	now      func() time.Time
	orgsFor  func(ctx context.Context) ([]string, error)
	usersFor func(ctx context.Context, orgID, role string) ([]string, error)
	log      *slog.Logger

	mu     sync.Mutex
	jobs   map[string]bound
	wake   chan struct{}
	cancel context.CancelFunc
	tickMu sync.Mutex
}

// Open creates the platform tables, binds loaded apps, and starts the scheduler.
func Open(ctx context.Context, host *module.Host) (*Runtime, error) {
	db, err := poolFromHost(host)
	if err != nil {
		return nil, err
	}
	store, err := OpenStore(ctx, db)
	if err != nil {
		return nil, err
	}
	rt := New(store, engineInvoker{host: host})
	rt.host = host
	if host != nil && host.Log != nil {
		rt.log = host.Log
	}
	engine.OnSpecMounted(func(mounted *module.Host, spec appspec.AppSpec) {
		if mounted != rt.host {
			return
		}
		rt.Bind(spec)
	})
	if host != nil {
		for _, mf := range host.Loaded {
			if app, ok := engine.AppFromHost(host, mf.Name); ok {
				rt.Bind(app.Spec())
			}
		}
		host.Provide(ServiceName, rt)
		host.OnStop(func(context.Context) error {
			rt.Stop()
			return nil
		})
	}
	rt.Start()
	return rt, nil
}

// New builds a runtime over an existing store. Tests pass a memory store and a fake invoker.
func New(store Store, invoke Invoker) *Runtime {
	return &Runtime{
		store: store, invoke: invoke,
		jobs: map[string]bound{},
		wake: make(chan struct{}, 1),
		log:  slog.Default(),
	}
}

// FromHost returns the runtime provided at boot.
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

// SetHooks wires workflow start, notify, and step completion.
func (rt *Runtime) SetHooks(h Hooks) {
	rt.mu.Lock()
	rt.hooks = h
	rt.mu.Unlock()
}

// SetClock replaces the clock. Tests use it.
func (rt *Runtime) SetClock(now func() time.Time) { rt.now = now }

// SetOrgs replaces organization lookup. Tests use it.
func (rt *Runtime) SetOrgs(fn func(context.Context) ([]string, error)) { rt.orgsFor = fn }

// SetUsers replaces role membership lookup. Tests use it.
func (rt *Runtime) SetUsers(fn func(context.Context, string, string) ([]string, error)) {
	rt.usersFor = fn
}

func (rt *Runtime) clock() time.Time {
	if rt.now != nil {
		return rt.now()
	}
	return time.Now()
}

func (rt *Runtime) currentHooks() Hooks {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	return rt.hooks
}

// Bind replaces the jobs and scheduled workflows contributed by one app.
func (rt *Runtime) Bind(spec appspec.AppSpec) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	for key, b := range rt.jobs {
		if b.app == spec.Name {
			delete(rt.jobs, key)
		}
	}
	for _, j := range spec.Jobs {
		rt.jobs[spec.Name+"\x00"+j.Name] = bound{app: spec.Name, spec: j}
	}
	for _, w := range spec.Workflows {
		if strings.TrimSpace(w.Trigger.Schedule) == "" {
			continue
		}
		rt.jobs[spec.Name+"\x00"+w.Name] = bound{app: spec.Name, spec: appspec.JobSpec{
			Name: w.Name, Schedule: w.Trigger.Schedule, As: w.Trigger.As, Workflow: w.Name,
		}}
	}
}

func (rt *Runtime) lookup(app, name string) (bound, bool) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	b, ok := rt.jobs[app+"\x00"+name]
	return b, ok
}

func (rt *Runtime) snapshot() []bound {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	out := make([]bound, 0, len(rt.jobs))
	for _, b := range rt.jobs {
		out = append(out, b)
	}
	return out
}

// Start begins the scheduler loop.
func (rt *Runtime) Start() {
	ctx, cancel := context.WithCancel(context.Background())
	rt.mu.Lock()
	rt.cancel = cancel
	rt.mu.Unlock()
	go rt.loop(ctx)
}

// Stop cancels the scheduler loop.
func (rt *Runtime) Stop() {
	rt.mu.Lock()
	cancel := rt.cancel
	rt.cancel = nil
	rt.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (rt *Runtime) loop(ctx context.Context) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			_ = rt.Tick(ctx)
		case <-rt.wake:
			_ = rt.Tick(ctx)
		}
	}
}

func (rt *Runtime) kick() {
	select {
	case rt.wake <- struct{}{}:
	default:
	}
}

// Tick evaluates schedules and does not catch up on missed times.
func (rt *Runtime) Tick(ctx context.Context) error {
	rt.tickMu.Lock()
	defer rt.tickMu.Unlock()
	now := rt.clock()
	if err := rt.tickDefinitions(ctx, now); err != nil {
		return err
	}
	return rt.tickSteps(ctx, now)
}

func (rt *Runtime) tickDefinitions(ctx context.Context, now time.Time) error {
	orgs, err := rt.orgIDs(ctx)
	if err != nil {
		return err
	}
	for _, b := range rt.snapshot() {
		if strings.TrimSpace(b.spec.Schedule) == "" {
			continue
		}
		cron, err := appspec.ParseCron(b.spec.Schedule)
		if err != nil {
			continue
		}
		action := actionFromSpec(b.app, b.spec)
		for _, org := range orgs {
			row, ok, err := rt.store.GetSchedule(ctx, b.app, b.spec.Name, org, "", "")
			if err != nil {
				return err
			}
			if !ok {
				if err := rt.store.UpsertSchedule(ctx, Schedule{
					App: b.app, Job: b.spec.Name, OrgID: org, NextRunAt: cron.Next(now),
				}); err != nil {
					return err
				}
				continue
			}
			if err := rt.evaluate(ctx, row, cron, action, now); err != nil && rt.log != nil {
				rt.log.Error("job", "job", b.spec.Name, "org", org, "err", err)
			}
		}
	}
	return nil
}

func (rt *Runtime) tickSteps(ctx context.Context, now time.Time) error {
	rows, err := rt.store.ListStepSchedules(ctx)
	if err != nil {
		return err
	}
	for _, row := range rows {
		if row.Action == nil || strings.TrimSpace(row.Action.Schedule) == "" {
			continue
		}
		cron, err := appspec.ParseCron(row.Action.Schedule)
		if err != nil {
			continue
		}
		if err := rt.evaluate(ctx, row, cron, *row.Action, now); err != nil && rt.log != nil {
			rt.log.Error("job step", "step", row.StepKey, "err", err)
		}
	}
	return nil
}

func (rt *Runtime) evaluate(ctx context.Context, row Schedule, cron appspec.Cron, action Action, now time.Time) error {
	if row.NextRunAt.After(now) {
		return nil
	}
	if row.Once {
		return rt.evaluateOnce(ctx, row, action, now)
	}
	missed, due, following := advance(cron, row.NextRunAt, now)
	for _, slot := range missed {
		if err := rt.recordMissed(ctx, action, row, slot); err != nil {
			return err
		}
	}
	if due != nil {
		if _, err := rt.perform(ctx, action, row, *due, "", false); err != nil && rt.log != nil {
			rt.log.Error("job run", "job", action.Name, "err", err)
		}
	}
	row.NextRunAt = following
	return rt.store.UpsertSchedule(ctx, row)
}

func (rt *Runtime) evaluateOnce(ctx context.Context, row Schedule, action Action, now time.Time) error {
	if now.Sub(row.NextRunAt) > Grace {
		if err := rt.recordMissed(ctx, action, row, row.NextRunAt); err != nil {
			return err
		}
		if err := rt.store.DeleteSchedule(ctx, row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey); err != nil {
			return err
		}
		if row.WorkflowRunID != "" {
			rt.stepDone(ctx, row.WorkflowRunID, row.StepKey, false, MissedMessage)
		}
		return nil
	}
	if _, err := rt.perform(ctx, action, row, row.NextRunAt, "", false); err != nil && rt.log != nil {
		rt.log.Error("job run", "job", action.Name, "err", err)
	}
	return rt.store.DeleteSchedule(ctx, row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey)
}

func (rt *Runtime) recordMissed(ctx context.Context, action Action, row Schedule, slot time.Time) error {
	now := rt.clock()
	return rt.store.CreateRun(ctx, Run{
		ID: uuid.NewString(), OrgID: row.OrgID, App: action.App, Job: action.Name,
		Status: RunFailed, Error: MissedMessage, ScheduledFor: slot,
		WorkflowRunID: row.WorkflowRunID, StepKey: row.StepKey,
		CreatedAt: now, FinishedAt: now,
	})
}

func (rt *Runtime) perform(ctx context.Context, action Action, row Schedule, slot time.Time, caller string, manual bool) (Run, error) {
	now := rt.clock()
	run := Run{
		ID: uuid.NewString(), OrgID: row.OrgID, App: action.App, Job: action.Name,
		Status: RunRunning, ScheduledFor: slot, Manual: manual,
		WorkflowRunID: row.WorkflowRunID, StepKey: row.StepKey,
		StartedAt: now, CreatedAt: now,
	}
	user, err := rt.principal(ctx, row.OrgID, action, caller)
	if err != nil {
		run.Status = RunFailed
		run.Error = err.Error()
		run.FinishedAt = now
		if cerr := rt.store.CreateRun(ctx, run); cerr != nil {
			return Run{}, cerr
		}
		if row.WorkflowRunID != "" && !action.Persist {
			rt.stepDone(ctx, row.WorkflowRunID, row.StepKey, false, err.Error())
		}
		return run, nil
	}
	run.UserID = user
	if err := rt.store.CreateRun(ctx, run); err != nil {
		return Run{}, err
	}
	execErr := rt.exec(ctx, action, row, user)
	status := RunSucceeded
	errText := ""
	if execErr != nil {
		status = RunFailed
		errText = execErr.Error()
	}
	if err := rt.store.FinishRun(ctx, run.ID, status, errText); err != nil {
		return Run{}, err
	}
	run.Status = status
	run.Error = errText
	run.FinishedAt = rt.clock()
	if row.WorkflowRunID != "" && !action.Persist {
		rt.stepDone(ctx, row.WorkflowRunID, row.StepKey, execErr == nil, errText)
	}
	return run, nil
}

func (rt *Runtime) stepDone(ctx context.Context, workflowRunID, stepKey string, ok bool, errText string) {
	if h := rt.currentHooks(); h.StepDone != nil {
		if err := h.StepDone(ctx, workflowRunID, stepKey, ok, errText); err != nil && rt.log != nil {
			rt.log.Error("job step done", "run", workflowRunID, "step", stepKey, "err", err)
		}
	}
}

func (rt *Runtime) exec(ctx context.Context, action Action, row Schedule, user string) error {
	switch action.Kind {
	case appspec.JobCommand, appspec.JobQuery:
		if rt.invoke == nil {
			return fmt.Errorf("job %s: no invoker", action.Name)
		}
		_, err := rt.invoke.Invoke(ctx, action.Ref, row.OrgID, user, action.FromStep, action.Args)
		return err
	case appspec.JobWorkflow:
		h := rt.currentHooks()
		if h.StartWorkflow == nil {
			return fmt.Errorf("job %s: workflow runner is not ready", action.Name)
		}
		app, name := splitRef(action.App, action.Ref)
		_, err := h.StartWorkflow(ctx, row.OrgID, user, app, name, map[string]any{})
		return err
	case appspec.JobNotify:
		h := rt.currentHooks()
		if h.Notify == nil {
			return fmt.Errorf("job %s: notify is not ready", action.Name)
		}
		return h.Notify(ctx, row.OrgID, action.To, action.Message, row.WorkflowRunID, row.StepKey, action.Level, action.SendMail)
	case "":
		if !action.FromStep || row.WorkflowRunID == "" {
			return fmt.Errorf("job %s: no action", action.Name)
		}
		h := rt.currentHooks()
		if h.PulseOut == nil {
			return fmt.Errorf("job %s: workflow out pulse is not ready", action.Name)
		}
		return h.PulseOut(ctx, row.WorkflowRunID, row.StepKey)
	default:
		return fmt.Errorf("job %s: no action", action.Name)
	}
}

// RunNow enqueues a manual run as the signed-in user and does not move the schedule.
func (rt *Runtime) RunNow(ctx context.Context, orgID, userID, app, name string) (Run, error) {
	return rt.runNamed(ctx, orgID, userID, app, name, true)
}

// Enqueue runs a background job now as the caller. A schedule, when set, is left alone.
func (rt *Runtime) Enqueue(ctx context.Context, orgID, userID, app, name string) (Run, error) {
	return rt.runNamed(ctx, orgID, userID, app, name, false)
}

func (rt *Runtime) runNamed(ctx context.Context, orgID, userID, app, name string, manual bool) (Run, error) {
	b, ok := rt.lookup(app, name)
	if !ok {
		return Run{}, fmt.Errorf("job %s.%s not found", app, name)
	}
	action := actionFromSpec(app, b.spec)
	action.As = ""
	return rt.perform(ctx, action, Schedule{App: app, Job: name, OrgID: orgID}, rt.clock(), userID, manual)
}

// ArmStep registers a workflow job step. immediate is true when the step already finished.
func (rt *Runtime) ArmStep(ctx context.Context, orgID, userID, app, workflowRunID, stepKey string, step appspec.WorkflowStepSpec) (bool, error) {
	action, schedExpr, err := rt.resolveStep(app, step)
	if err != nil {
		return false, err
	}
	action.FromStep = true
	action.Persist = step.Persist
	row := Schedule{
		App: app, Job: action.Name, OrgID: orgID,
		WorkflowRunID: workflowRunID, StepKey: stepKey,
	}
	if schedExpr == "" {
		if step.Persist {
			return false, fmt.Errorf("job step %s: persist requires a schedule", stepKey)
		}
		action.Once = true
		if _, err := rt.perform(ctx, action, row, rt.clock(), userID, false); err != nil {
			return false, err
		}
		return true, nil
	}
	cron, err := appspec.ParseCron(schedExpr)
	if err != nil {
		return false, err
	}
	action.Schedule = schedExpr
	action.Once = !step.Persist
	row.NextRunAt = cron.Next(rt.clock())
	row.Once = action.Once
	row.Persist = step.Persist
	row.Action = &action
	if err := rt.store.UpsertSchedule(ctx, row); err != nil {
		return false, err
	}
	return false, nil
}

// Disarm stops a workflow step's schedule.
func (rt *Runtime) Disarm(ctx context.Context, workflowRunID, stepKey string) error {
	return rt.store.DeleteStep(ctx, workflowRunID, stepKey)
}

// DeleteWorkflowRun removes every scheduled workflow job step for one run.
func (rt *Runtime) DeleteWorkflowRun(ctx context.Context, workflowRunID string) error {
	return rt.store.DeleteWorkflowRun(ctx, workflowRunID)
}

// DismissWorkflowRuns marks in-flight job occurrences for one workflow run dismissed.
func (rt *Runtime) DismissWorkflowRuns(ctx context.Context, workflowRunID string) error {
	return rt.store.DismissWorkflowRuns(ctx, workflowRunID, "dismissed")
}

// DismissRun marks one job occurrence dismissed and disarms its workflow step schedule when linked.
func (rt *Runtime) DismissRun(ctx context.Context, orgID, id string) (Run, error) {
	run, err := rt.store.GetRun(ctx, id)
	if err != nil {
		return Run{}, err
	}
	if orgID != "" && run.OrgID != orgID {
		return Run{}, fmt.Errorf("job run %s not found", id)
	}
	switch run.Status {
	case RunSucceeded, RunDismissed:
		return run, nil
	}
	if strings.TrimSpace(run.WorkflowRunID) != "" && strings.TrimSpace(run.StepKey) != "" {
		_ = rt.store.DeleteStep(ctx, run.WorkflowRunID, run.StepKey)
	}
	if err := rt.store.FinishRun(ctx, id, RunDismissed, "dismissed"); err != nil {
		return Run{}, err
	}
	return rt.store.GetRun(ctx, id)
}

func (rt *Runtime) resolveStep(app string, step appspec.WorkflowStepSpec) (Action, string, error) {
	if name := strings.TrimSpace(step.Job); name != "" {
		b, ok := rt.lookup(app, name)
		if !ok {
			return Action{}, "", fmt.Errorf("unknown job %s.%s", app, name)
		}
		action := actionFromSpec(app, b.spec)
		sched := strings.TrimSpace(step.Schedule)
		if sched == "" {
			sched = strings.TrimSpace(b.spec.Schedule)
		}
		if as := strings.TrimSpace(step.As); as != "" {
			action.As = as
		}
		return action, sched, nil
	}
	inline := jobFromStep(step)
	action := actionFromSpec(app, inline)
	action.Name = step.ID
	action.Args = step.Args
	return action, strings.TrimSpace(step.Schedule), nil
}

// Runs lists occurrences for an org, newest first.
func (rt *Runtime) Runs(ctx context.Context, orgID string) ([]Run, error) {
	return rt.store.ListRuns(ctx, orgID)
}

// Run returns one occurrence.
func (rt *Runtime) Run(ctx context.Context, id string) (Run, error) {
	return rt.store.GetRun(ctx, id)
}

func actionFromSpec(app string, j appspec.JobSpec) Action {
	return Action{
		Kind: j.Kind(), Ref: j.ActionRef(app), To: j.To, Message: j.Message, Level: j.Level, As: j.As,
		SendMail: j.SendMail, App: app, Name: j.Name,
	}
}

func jobFromStep(step appspec.WorkflowStepSpec) appspec.JobSpec {
	return appspec.JobSpec{
		Name: step.ID, Schedule: step.Schedule, As: step.As,
		Command: step.Command, Query: step.Query, Workflow: step.Workflow,
		To: step.To, Message: step.Message, Level: step.Level, SendMail: step.SendMail,
	}
}

func splitRef(owner, ref string) (string, string) {
	ref = strings.TrimSpace(ref)
	app, name, ok := strings.Cut(ref, ".")
	if !ok || app == "" || name == "" {
		return owner, ref
	}
	return app, name
}
