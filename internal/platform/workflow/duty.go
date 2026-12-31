package workflow

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// DutyServiceName is the host service the task gate provides.
const DutyServiceName = "platform.duties"

// DutyStepRequest opens a duty request for one waiting workflow step.
type DutyStepRequest struct {
	OrgID, UserID                 string
	App, Workflow, RunID, StepKey string
	Step                          appspec.WorkflowStepSpec
	Model, RecordID               string
	StatusField, TargetStatus     string
}

// DutyGate connects workflow duty steps to the duties app.
type DutyGate interface {
	OpenDutyStep(ctx context.Context, req DutyStepRequest) (map[string]any, error)
	CancelDutyRun(ctx context.Context, orgID, runID string) error
}

// SetDutyGate wires a duty gate directly (tests and embedded runtimes).
func (rt *Runtime) SetDutyGate(g DutyGate) {
	rt.mu.Lock()
	rt.dutyGate = g
	rt.mu.Unlock()
}

func (rt *Runtime) gate() DutyGate {
	rt.mu.Lock()
	g := rt.dutyGate
	rt.mu.Unlock()
	if g != nil {
		return g
	}
	if rt.host == nil {
		return nil
	}
	raw, ok := rt.host.Lookup(DutyServiceName)
	if !ok {
		return nil
	}
	g, _ = raw.(DutyGate)
	return g
}

func (rt *Runtime) openDutyStep(ctx context.Context, run Run, step *Step) error {
	gate := rt.gate()
	if gate == nil {
		return rt.fail(ctx, run, step, fmt.Errorf("duties service is not available"))
	}
	req := DutyStepRequest{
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
	output, err := gate.OpenDutyStep(ctx, req)
	if err != nil {
		return rt.fail(ctx, run, step, err)
	}
	return rt.store.FinishStep(ctx, run.ID, step.ID, StepWaiting, RunWaiting, "", output)
}

func (rt *Runtime) cancelRunDuties(ctx context.Context, run Run) {
	if gate := rt.gate(); gate != nil {
		_ = gate.CancelDutyRun(ctx, run.OrgID, run.ID)
	}
}

// FinishDutyStep resumes a waiting duty step after a decision.
func (rt *Runtime) FinishDutyStep(ctx context.Context, orgID, runID, stepKey string, approved bool, output map[string]any) error {
	run, steps, err := rt.store.GetRun(ctx, runID)
	if err != nil {
		return err
	}
	if orgID != "" && run.OrgID != orgID {
		return fmt.Errorf("workflow run %s not found", runID)
	}
	var step *Step
	for i := range steps {
		if steps[i].Key == stepKey && steps[i].Status == StepWaiting && steps[i].Spec.Kind() == appspec.StepDuty {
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
			msg = "duty rejected"
		} else {
			msg = "duty rejected: " + msg
		}
		return rt.fail(ctx, run, step, fmt.Errorf("%s", msg))
	}
	overlay := map[string]any{"dutyDecision": "approved"}
	for k, v := range output {
		overlay[k] = v
	}
	return rt.resumeWaitingStep(ctx, run.ID, step.ID, output, overlay)
}
