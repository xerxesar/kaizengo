package workflow

import (
	"context"
	"strings"

	"kaizengo/internal/domain/appspec"
)

// syncInputConditions re-evaluates succeeded conditions that read run input.
// Hold commands merge new field values after a condition already ran (e.g. gate before approval).
func (rt *Runtime) syncInputConditions(ctx context.Context, run Run) error {
	if !runActive(run.Status) {
		return nil
	}
	_, steps, err := rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return err
	}
	outputs := stepOutputs(steps)
	changed := false
	for _, st := range steps {
		if st.Spec.Kind() != appspec.StepCondition || st.Status != StepSucceeded {
			continue
		}
		if !conditionUsesInput(st.Spec) {
			continue
		}
		ok, err := evalConditionStep(st.Spec, run.Input, outputs)
		if err != nil {
			return err
		}
		prev, _ := st.Output["result"].(bool)
		if ok == prev {
			continue
		}
		out := map[string]any{"result": ok}
		if err := rt.store.UpdateStepOutput(ctx, run.ID, st.ID, out); err != nil {
			return err
		}
		outputs[st.Key] = out
		changed = true
	}
	if !changed {
		return nil
	}
	run, steps, err = rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return err
	}
	byKey := indexSteps(steps)
	skipInactiveBranches(run.Definition, byKey)
	for i := range steps {
		st := &steps[i]
		if st.Status != StepSkipped {
			continue
		}
		if err := rt.store.FinishStep(ctx, run.ID, st.ID, StepSkipped, RunRunning, "", nil); err != nil {
			return err
		}
	}
	if err := rt.releaseJobsForRun(ctx, run); err != nil {
		return err
	}
	rt.kick()
	return nil
}

func stepOutputs(steps []Step) map[string]map[string]any {
	out := map[string]map[string]any{}
	for _, st := range steps {
		if st.Status == StepSucceeded && st.Output != nil {
			out[st.Key] = st.Output
		}
	}
	return out
}

func conditionUsesInput(spec appspec.WorkflowStepSpec) bool {
	if spec.Criteria.Active() {
		return strings.Contains(string(spec.Criteria.Raw()), "$.input")
	}
	return strings.Contains(strings.TrimSpace(spec.Field), "$.input")
}