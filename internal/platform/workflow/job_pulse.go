package workflow

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// PulseJobOut runs each successor on the job step's default out edges (no when label).
// Persist jobs stay waiting; notify targets can fire again on every tick.
func (rt *Runtime) PulseJobOut(ctx context.Context, workflowRunID, stepKey string) error {
	run, steps, err := rt.store.GetRun(ctx, workflowRunID)
	if err != nil {
		return err
	}
	if !runActive(run.Status) {
		return nil
	}
	var jobStep *Step
	for i := range steps {
		if steps[i].Key == stepKey {
			jobStep = &steps[i]
			break
		}
	}
	if jobStep == nil || jobStep.Spec.Kind() != appspec.StepJob {
		return fmt.Errorf("workflow job %s is missing", stepKey)
	}
	if jobStep.Status != StepWaiting {
		return fmt.Errorf("workflow job %s is not armed", stepKey)
	}
	flow := appspec.ResolvedFlow(run.Definition)
	for _, e := range flow.Edges {
		if e.From != stepKey || strings.TrimSpace(e.When) != "" {
			continue
		}
		var target *Step
		for i := range steps {
			if steps[i].Key == e.To {
				target = &steps[i]
				break
			}
		}
		if target == nil {
			continue
		}
		run, steps, err = rt.store.GetRun(ctx, workflowRunID)
		if err != nil {
			return err
		}
		for i := range steps {
			if steps[i].Key == e.To {
				target = &steps[i]
				break
			}
		}
		if err := rt.pulseStep(ctx, run, target); err != nil {
			return err
		}
	}
	rt.kick()
	return nil
}

func (rt *Runtime) pulseStep(ctx context.Context, run Run, step *Step) error {
	switch step.Spec.Kind() {
	case appspec.StepNotify:
		return rt.fireNotifyStep(ctx, run, step)
	case appspec.StepCommand, appspec.StepQuery:
		if step.Status != StepPending {
			return nil
		}
		cp := *step
		return rt.execute(ctx, &cp)
	default:
		return fmt.Errorf("job out to %s (%s) is not supported for pulse", step.Key, step.Spec.Type)
	}
}

func (rt *Runtime) fireNotifyStep(ctx context.Context, run Run, step *Step) error {
	_, steps, err := rt.store.GetRun(ctx, run.ID)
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
	msg := bindStringEnv(benv, step.Spec.Message)
	if msg == "" {
		msg = "workflow " + run.Workflow
	}
	if err := rt.deliver(ctx, run, step.Key, NoteNotify, step.Spec.Level, step.Spec.To, msg, step.Spec.SendMail); err != nil {
		return err
	}
	if step.Status == StepPending {
		return rt.succeed(ctx, run, step, map[string]any{"message": msg})
	}
	return nil
}