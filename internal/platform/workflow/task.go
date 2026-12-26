package workflow

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// TaskServiceName is the host service the task gate provides.
const TaskServiceName = "platform.task"

// TaskStepRequest opens a task request for one waiting workflow step.
type TaskStepRequest struct {
	OrgID, UserID                 string
	App, Workflow, RunID, StepKey string
	Step                          appspec.WorkflowStepSpec
	Model, RecordID               string
	StatusField, TargetStatus     string
}

// TaskGate connects workflow task steps to the task app.
type TaskGate interface {
	OpenTaskStep(ctx context.Context, req TaskStepRequest) (map[string]any, error)
	CancelTaskRun(ctx context.Context, orgID, runID string) error
}

// SetTaskGate wires a task gate directly (tests and embedded runtimes).
func (rt *Runtime) SetTaskGate(g TaskGate) {
	rt.mu.Lock()
	rt.taskGate = g
	rt.mu.Unlock()
}

func (rt *Runtime) gate() TaskGate {
	rt.mu.Lock()
	g := rt.taskGate
	rt.mu.Unlock()
	if g != nil {
		return g
	}
	if rt.host == nil {
		return nil
	}
	raw, ok := rt.host.Lookup(TaskServiceName)
	if !ok {
		return nil
	}
	g, _ = raw.(TaskGate)
	return g
}

func (rt *Runtime) openTaskStep(ctx context.Context, run Run, step *Step) error {
	gate := rt.gate()
	if gate == nil {
		return rt.fail(ctx, run, step, fmt.Errorf("task service is not available"))
	}
	req := TaskStepRequest{
		OrgID: run.OrgID, UserID: run.UserID,
		App: run.App, Workflow: run.Workflow, RunID: run.ID, StepKey: step.Key,
		Step:         step.Spec,
		Model:        strings.TrimSpace(run.Definition.Record.Model),
		RecordID:     primaryRecordID(run.Context, run.Input),
		StatusField:  strings.TrimSpace(run.Definition.Record.StatusField),
		TargetStatus: strings.TrimSpace(run.Definition.Record.Start),
	}
	if req.StatusField == "" {
		req.StatusField = "status"
	}
	output, err := gate.OpenTaskStep(ctx, req)
	if err != nil {
		return rt.fail(ctx, run, step, err)
	}
	return rt.store.FinishStep(ctx, run.ID, step.ID, StepWaiting, RunWaiting, "", output)
}

func (rt *Runtime) cancelRunTasks(ctx context.Context, run Run) {
	if gate := rt.gate(); gate != nil {
		_ = gate.CancelTaskRun(ctx, run.OrgID, run.ID)
	}
}

// FinishTaskStep resumes a waiting task step after a decision.
func (rt *Runtime) FinishTaskStep(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
	run, steps, err := rt.store.GetRun(ctx, runID)
	if err != nil {
		return err
	}
	if orgID != "" && run.OrgID != orgID {
		return fmt.Errorf("workflow run %s not found", runID)
	}
	var step *Step
	for i := range steps {
		if steps[i].Key == stepKey && steps[i].Status == StepWaiting && steps[i].Spec.Kind() == appspec.StepTask {
			step = &steps[i]
			break
		}
	}
	if step == nil {
		return nil
	}
	if !approved {
		msg := strings.TrimSpace(fmt.Sprint(output["message"]))
		if msg == "" || msg == "<nil>" {
			msg = "task rejected"
		} else {
			msg = "task rejected: " + msg
		}
		return rt.fail(ctx, run, step, fmt.Errorf("%s", msg))
	}
	overlay := map[string]any{"taskDecision": "approved"}
	for k, v := range output {
		overlay[k] = v
	}
	if err := rt.store.MergeRunInput(ctx, run.ID, overlay); err != nil {
		return err
	}
	if fresh, _, err := rt.store.GetRun(ctx, run.ID); err == nil {
		run = fresh
	}
	wait := Step{RunID: run.ID, ID: step.ID, Key: step.Key, Spec: step.Spec}
	if err := rt.succeed(ctx, run, &wait, output); err != nil {
		return err
	}
	run, _, err = rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return err
	}
	if err := rt.syncInputConditions(ctx, run); err != nil {
		return err
	}
	rt.kick()
	return nil
}
