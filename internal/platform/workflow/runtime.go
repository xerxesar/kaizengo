package workflow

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
	"kaizengo/internal/platform/job"
	"kaizengo/internal/runtime/engine"

	"github.com/google/uuid"
)

const ServiceName = "platform.workflow"

// Invoker calls a command or query by app.name.
type Invoker interface {
	Invoke(ctx context.Context, ref, orgID, userID string, args map[string]any) (any, error)
}

type engineInvoker struct {
	host *module.Host
}

func (e engineInvoker) Invoke(ctx context.Context, ref, orgID, userID string, args map[string]any) (any, error) {
	ctx = auth.WithPrincipal(ctx, &auth.Principal{UserID: userID, OrgID: orgID})
	return engine.Invoke(ctx, e.host, ref, engine.Call{OrgID: orgID, UserID: userID, FromWorkflow: true}, args)
}

// Runtime binds workflow specs and drains the run queue.
type Runtime struct {
	store    Store
	invoke   Invoker
	host     *module.Host
	worker   string
	log      *slog.Logger
	usersFor func(ctx context.Context, orgID, role string) ([]string, error)

	mu           sync.Mutex
	byCommand    map[string][]bound
	byName       map[string]bound
	commandWaits map[string][]commandWait
	dutyGate     DutyGate
	jobRT        *job.Runtime
	wake         chan struct{}
	cancel       context.CancelFunc
	tickMu       sync.Mutex
}

type bound struct {
	app  string
	spec appspec.WorkflowSpec
}

// Open creates the platform tables, binds loaded apps, and starts the runner.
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
	engine.OnCommand(rt.onCommand)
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
		if jr, err := job.FromHost(host); err == nil {
			rt.jobRT = jr
			jr.SetHooks(job.Hooks{
				StartWorkflow: rt.StartNamed,
				Notify: func(ctx context.Context, orgID, audience, message, workflowRunID, stepKey, level string, sendMail bool) error {
					return rt.Deliver(ctx, orgID, audience, message, workflowRunID, stepKey, level, sendMail)
				},
				PulseOut: rt.PulseJobOut,
				StepDone: rt.FinishJobStep,
			})
		}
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
		store: store, invoke: invoke, worker: uuid.NewString(),
		byCommand:    map[string][]bound{},
		byName:       map[string]bound{},
		commandWaits: map[string][]commandWait{},
		wake:         make(chan struct{}, 1),
		log:          slog.Default(),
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

// Bind replaces the workflows contributed by one app.
func (rt *Runtime) Bind(spec appspec.AppSpec) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	for key, list := range rt.byCommand {
		var kept []bound
		for _, b := range list {
			if b.app != spec.Name {
				kept = append(kept, b)
			}
		}
		if len(kept) == 0 {
			delete(rt.byCommand, key)
		} else {
			rt.byCommand[key] = kept
		}
	}
	if rt.byName == nil {
		rt.byName = map[string]bound{}
	}
	for key, b := range rt.byName {
		if b.app == spec.Name {
			delete(rt.byName, key)
		}
	}
	for _, w := range spec.Workflows {
		snap := w
		if cloned, err := cloneWorkflowSpec(w); err == nil {
			snap = cloned
		}
		rt.byName[spec.Name+"."+w.Name] = bound{app: spec.Name, spec: snap}
		if strings.TrimSpace(w.Trigger.Command) == "" {
			continue
		}
		ref := w.TriggerRef(spec.Name)
		rt.byCommand[ref] = append(rt.byCommand[ref], bound{app: spec.Name, spec: snap})
	}
}

// StartNamed starts one workflow by app and name. Scheduled jobs use it.
func (rt *Runtime) StartNamed(ctx context.Context, orgID, userID, app, name string, input map[string]any) (string, error) {
	rt.mu.Lock()
	b, ok := rt.byName[app+"."+name]
	rt.mu.Unlock()
	if !ok {
		return "", fmt.Errorf("workflow %s.%s not found", app, name)
	}
	if input == nil {
		input = map[string]any{}
	}
	return rt.start(ctx, orgID, userID, b, input)
}

// Deliver writes an inbox notification; optional mail when sendMail is true.
func (rt *Runtime) Deliver(ctx context.Context, orgID, audience, message, workflowRunID, stepKey, level string, sendMail bool) error {
	return rt.deliver(ctx, Run{ID: workflowRunID, OrgID: orgID, Input: map[string]any{}}, stepKey, NoteNotify, level, audience, message, sendMail)
}

// FinishJobStep completes a one-shot job step after its run finishes.
func (rt *Runtime) FinishJobStep(ctx context.Context, workflowRunID, stepKey string, ok bool, errText string) error {
	if jr := rt.jobsRuntime(); jr != nil {
		_ = jr.Disarm(ctx, workflowRunID, stepKey)
	}
	run, steps, err := rt.store.GetRun(ctx, workflowRunID)
	if err != nil {
		return err
	}
	var step *Step
	for i := range steps {
		if steps[i].Key != stepKey {
			continue
		}
		switch steps[i].Status {
		case StepWaiting, StepLeased, StepPending:
			step = &steps[i]
		}
	}
	if step == nil {
		return fmt.Errorf("job step %s is not active", stepKey)
	}
	if ok {
		return rt.succeed(ctx, run, step, map[string]any{"ok": true})
	}
	if errText == "" {
		errText = "job failed"
	}
	return rt.fail(ctx, run, step, fmt.Errorf("%s", errText))
}

func (rt *Runtime) jobsRuntime() *job.Runtime {
	if rt.jobRT != nil {
		return rt.jobRT
	}
	if rt.host == nil {
		return nil
	}
	jr, err := job.FromHost(rt.host)
	if err != nil {
		return nil
	}
	rt.jobRT = jr
	return jr
}

func (rt *Runtime) onCommand(ctx context.Context, ev engine.CommandDone) {
	if ev.Host != rt.host {
		return
	}
	rt.resumeCommandWaits(ctx, ev)
	rt.mu.Lock()
	matched := append([]bound(nil), rt.byCommand[ev.App+"."+ev.Name]...)
	rt.mu.Unlock()
	input := asMap(ev.Result)
	for k, v := range ev.Args {
		if _, ok := input[k]; !ok {
			input[k] = v
		}
	}
	for _, b := range matched {
		if _, err := rt.start(ctx, ev.OrgID, ev.UserID, b, input); err != nil && rt.log != nil {
			rt.log.Error("workflow start", "workflow", b.spec.Name, "err", err)
		}
	}
}

func (rt *Runtime) start(ctx context.Context, orgID, userID string, b bound, input map[string]any) (string, error) {
	def, err := cloneWorkflowSpec(b.spec)
	if err != nil {
		return "", fmt.Errorf("snapshot workflow %s.%s: %w", b.app, b.spec.Name, err)
	}
	runID := uuid.NewString()
	steps := make([]Step, len(def.Steps))
	for i, spec := range def.Steps {
		steps[i] = Step{
			ID: uuid.NewString(), RunID: runID, Key: spec.ID, Type: spec.Type,
			Position: i, Status: StepPending, Spec: spec,
		}
	}
	run := Run{
		ID: runID, OrgID: orgID, UserID: userID,
		App: b.app, Workflow: def.Name, Status: RunRunning,
		Input: input, Context: initialRunContext(b.app, def.Record, input),
		Definition: def, DefinitionRevision: rt.domainRevision(ctx, b.app),
		CreatedAt: time.Now(),
	}
	if err := rt.store.CreateRun(ctx, run, steps); err != nil {
		return "", err
	}
	rt.setRecordStatus(ctx, run, def.Record.Start, true)
	rt.kick()
	return runID, nil
}

// Start begins the background drain loop.
func (rt *Runtime) Start() {
	ctx, cancel := context.WithCancel(context.Background())
	rt.mu.Lock()
	rt.cancel = cancel
	rt.mu.Unlock()
	go rt.loop(ctx)
}

// Stop cancels the drain loop.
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

// Tick claims and finishes every step that can run now.
func (rt *Runtime) Tick(ctx context.Context) error {
	rt.tickMu.Lock()
	defer rt.tickMu.Unlock()
	if err := rt.tryReleaseJobs(ctx); err != nil {
		return err
	}
	for {
		step, err := rt.store.Claim(ctx, rt.worker)
		if err != nil || step == nil {
			return err
		}
		if err := rt.execute(ctx, step); err != nil && rt.log != nil {
			rt.log.Error("workflow step", "step", step.Key, "err", err)
		}
	}
}

func (rt *Runtime) execute(ctx context.Context, step *Step) error {
	run, steps, err := rt.store.GetRun(ctx, step.RunID)
	if err != nil {
		return err
	}
	outputs := map[string]map[string]any{}
	for _, st := range steps {
		if st.Status == StepSucceeded && st.Output != nil {
			outputs[st.Key] = st.Output
		}
	}
	benv := bindEnv{input: run.Input, context: run.Context, outputs: outputs}
	if step.Spec.Status != "" {
		rt.setRecordStatus(ctx, run, step.Spec.Status, false)
	}
	switch step.Spec.Kind() {
	case appspec.StepNotify:
		msg := bindStringEnv(benv, step.Spec.Message)
		if msg == "" {
			msg = "workflow " + run.Workflow
		}
		if err := rt.deliver(ctx, run, step.Key, NoteNotify, step.Spec.Level, step.Spec.To, msg, step.Spec.SendMail); err != nil {
			return err
		}
		return rt.succeed(ctx, run, step, map[string]any{"message": msg})
	case appspec.StepHold:
		cmd := step.Spec.HoldCommandRef(run.App)
		if cmd == "" {
			return rt.fail(ctx, run, step, fmt.Errorf("hold %s: command is required", step.Key))
		}
		rt.registerCommandWait(commandWait{
			orgID: run.OrgID, runID: run.ID, stepID: step.ID, command: cmd,
		})
		return rt.store.FinishStep(ctx, run.ID, step.ID, StepWaiting, RunWaiting, "", nil)
	case appspec.StepDuty:
		return rt.openDutyStep(ctx, run, step)
	case appspec.StepCondition:
		ok, err := evalConditionStep(step.Spec, run.Input, outputs)
		if err != nil {
			return rt.fail(ctx, run, step, err)
		}
		return rt.succeed(ctx, run, step, map[string]any{"result": ok})
	case appspec.StepJob:
		jr := rt.jobsRuntime()
		if jr == nil {
			return rt.fail(ctx, run, step, fmt.Errorf("jobs are not available"))
		}
		spec := step.Spec
		spec.Message = bindStringEnv(benv, spec.Message)
		spec.To = bindStringEnv(benv, spec.To)
		if len(spec.Args) > 0 {
			args, err := bindArgsEnv(benv, spec.Args)
			if err != nil {
				return rt.fail(ctx, run, step, err)
			}
			spec.Args = args
		}
		immediate, err := jr.ArmStep(ctx, run.OrgID, run.UserID, run.App, run.ID, step.Key, spec)
		if err != nil {
			return rt.fail(ctx, run, step, err)
		}
		if immediate {
			return nil
		}
		return rt.store.FinishStep(ctx, run.ID, step.ID, StepWaiting, RunWaiting, "", nil)
	case appspec.StepCommand, appspec.StepQuery:
		ref := step.Spec.OpRef(run.App)
		args, err := bindArgsEnv(benv, step.Spec.Args)
		if err != nil {
			return rt.fail(ctx, run, step, err)
		}
		out, err := rt.invoke.Invoke(ctx, ref, run.OrgID, run.UserID, args)
		if err != nil {
			return rt.fail(ctx, run, step, err)
		}
		output := asMap(out)
		if step.Spec.Kind() == appspec.StepCommand {
			if link := rt.recordLinkFromCommand(ref, output); link.ID != "" {
				ctxOverlay := mergeContextRecords(cloneMap(run.Context), step.Key, link)
				if model := strings.TrimSpace(link.Model); model != "" {
					ctxOverlay = mergeContextRecords(ctxOverlay, link.App+"."+model, link)
				}
				_ = rt.store.MergeRunContext(ctx, run.ID, ctxOverlay)
				run.Context = ctxOverlay
			}
		}
		return rt.succeed(ctx, run, step, output)
	default:
		return rt.fail(ctx, run, step, fmt.Errorf("unknown step type %q", step.Spec.Type))
	}
}

func (rt *Runtime) succeed(ctx context.Context, run Run, step *Step, output map[string]any) error {
	_, steps, err := rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return err
	}
	for i := range steps {
		if steps[i].ID == step.ID {
			steps[i].Status = StepSucceeded
			steps[i].Output = output
		}
	}
	byKey := indexSteps(steps)
	skipInactiveBranches(run.Definition, byKey)
	for i := range steps {
		st := &steps[i]
		if st.ID == step.ID || st.Status != StepSkipped {
			continue
		}
		if err := rt.store.FinishStep(ctx, run.ID, st.ID, StepSkipped, RunRunning, "", nil); err != nil {
			return err
		}
	}
	status := RunRunning
	if runShouldSucceed(run.Definition, steps) {
		status = RunSucceeded
		if run.Definition.Record.Done != "" {
			rt.setRecordStatus(ctx, run, run.Definition.Record.Done, false)
		}
	}
	if err := rt.store.FinishStep(ctx, run.ID, step.ID, StepSucceeded, status, "", output); err != nil {
		return err
	}
	if step.Spec.Kind() == appspec.StepCondition {
		if result, ok := output["result"].(bool); ok && result {
			if fresh, _, err := rt.store.GetRun(ctx, run.ID); err == nil {
				_ = rt.releaseJobsForRun(ctx, fresh)
			}
		}
	}
	return nil
}

func (rt *Runtime) fail(ctx context.Context, run Run, step *Step, cause error) error {
	rt.disarmRunJobs(ctx, run.ID)
	rt.cancelRunDuties(ctx, run)
	msg := cause.Error()
	_ = rt.deliver(ctx, run, step.Key, NoteFailure, "", "role:admin",
		fmt.Sprintf("%s step %s failed: %s", run.Workflow, step.Key, msg), true)
	if run.UserID != "" {
		_ = rt.deliver(ctx, run, step.Key, NoteFailure, "", "user:"+run.UserID,
			fmt.Sprintf("%s step %s failed: %s", run.Workflow, step.Key, msg), true)
	}
	value := run.Definition.Record.Fail
	if (strings.Contains(msg, "approval rejected") || strings.Contains(msg, "duty rejected")) && run.Definition.Record.Reject != "" {
		value = run.Definition.Record.Reject
	}
	if value != "" {
		rt.setRecordStatus(ctx, run, value, false)
	}
	if err := rt.store.FinishStep(ctx, run.ID, step.ID, StepFailed, RunFailed, msg, nil); err != nil {
		return err
	}
	return nil
}

func (rt *Runtime) disarmRunJobs(ctx context.Context, runID string) {
	jr := rt.jobsRuntime()
	if jr == nil {
		return
	}
	_ = jr.DeleteWorkflowRun(ctx, runID)
	_ = jr.DismissWorkflowRuns(ctx, runID)
}

func (rt *Runtime) setRecordStatus(ctx context.Context, run Run, value string, writeRun bool) {
	rec := run.Definition.Record
	if rt.host == nil || strings.TrimSpace(rec.Model) == "" {
		return
	}
	id := primaryRecordID(run.Context, run.Input)
	if id == "" {
		return
	}
	raw, ok := rt.host.Lookup(engine.ModelsKey(run.App))
	if !ok {
		return
	}
	reg, ok := raw.(*engine.ModelRegistry)
	if !ok || reg == nil {
		return
	}
	ctx = engine.WithActor(ctx, run.UserID)
	if rec.StatusField != "" && value != "" {
		if err := reg.SetLifecycleStatus(ctx, run.OrgID, rec.Model, id, rec.StatusField, value); err != nil && rt.log != nil {
			rt.log.Error("workflow record status", "model", rec.Model, "err", err)
		}
	}

	if writeRun && rec.RunField != "" {
		fields := map[string]any{rec.RunField: run.ID}
		if _, err := reg.Update(engine.WithInternal(ctx), run.OrgID, rec.Model, id, fields); err != nil && rt.log != nil {
			rt.log.Error("workflow record run", "model", rec.Model, "err", err)
		}
	}
}

// Approve is deprecated: job steps release via input: release edges; hold steps use CQRS commands.
func (rt *Runtime) Approve(ctx context.Context, orgID, userID, runID, decision string) (Run, error) {
	run, _, err := rt.store.GetRun(ctx, runID)
	if err != nil {
		return Run{}, err
	}
	if orgID != "" && run.OrgID != orgID {
		return Run{}, fmt.Errorf("workflow run %s not found", runID)
	}
	return Run{}, fmt.Errorf("run %s has nothing waiting", runID)
}

// Runs lists recent runs for an org.
func (rt *Runtime) Runs(ctx context.Context, orgID string) ([]Run, error) {
	return rt.store.ListRuns(ctx, orgID)
}

// Run returns one run and its steps.
func (rt *Runtime) Run(ctx context.Context, id string) (Run, []Step, error) {
	return rt.store.GetRun(ctx, id)
}

// Notifications lists ack messages for an org.
func (rt *Runtime) Notifications(ctx context.Context, orgID string) ([]Notification, error) {
	return rt.store.ListNotifications(ctx, orgID)
}

// Inbox is one user's notifications and mail.
func (rt *Runtime) Inbox(ctx context.Context, orgID, userID string) ([]Notification, []Mail, error) {
	notes, err := rt.store.ListForUser(ctx, orgID, userID)
	if err != nil {
		return nil, nil, err
	}
	mail, err := rt.store.ListMail(ctx, orgID, userID)
	return notes, mail, err
}

// MarkRead marks one notification or mail row read for that user.
func (rt *Runtime) MarkRead(ctx context.Context, orgID, userID, kind, id string) error {
	return rt.store.MarkRead(ctx, orgID, userID, kind, id)
}

// MarkAllRead marks every unread notification or mail row read for that user.
func (rt *Runtime) MarkAllRead(ctx context.Context, orgID, userID, kind string) error {
	return rt.store.MarkAllRead(ctx, orgID, userID, kind)
}

// CanApprove is always false; releases go through hold commands or job release edges.
func (rt *Runtime) CanApprove(context.Context, string, Run, []Step) bool {
	return false
}

func (rt *Runtime) recordLinkFromCommand(ref string, output map[string]any) RecordLink {
	id := strings.TrimSpace(fmt.Sprint(output["id"]))
	if id == "" || id == "<nil>" {
		return RecordLink{}
	}
	app, name, ok := strings.Cut(strings.TrimSpace(ref), ".")
	label := LabelFromFields(output)
	if !ok {
		return RecordLink{ID: id, Label: label}
	}
	spec, err := appspec.LoadApp(app)
	if err != nil {
		return RecordLink{App: app, ID: id, Label: label}
	}
	model := ""
	for _, c := range spec.Commands {
		if c.Name != name {
			continue
		}
		model = strings.TrimSpace(c.Returns)
		if model == "" {
			model = strings.TrimSpace(c.Create)
		}
		if model == "" {
			model = strings.TrimSpace(c.Update)
		}
		break
	}
	return RecordLink{
		App: app, Model: model, ID: id,
		Label: LabelFromFields(output),
	}
}
