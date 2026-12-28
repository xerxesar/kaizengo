package workflow

import (
	"context"
	"strings"

	"fmt"

	"kaizengo/internal/runtime/engine"
)

type commandWait struct {
	orgID, runID, stepID, command string
}

func (rt *Runtime) registerCommandWait(w commandWait) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	if rt.commandWaits == nil {
		rt.commandWaits = map[string][]commandWait{}
	}
	ref := strings.TrimSpace(w.command)
	if ref == "" {
		return
	}
	rt.commandWaits[ref] = append(rt.commandWaits[ref], w)
}

func (rt *Runtime) unregisterCommandWait(runID, stepID string) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	for ref, list := range rt.commandWaits {
		out := list[:0]
		for _, w := range list {
			if w.runID == runID && w.stepID == stepID {
				continue
			}
			out = append(out, w)
		}
		if len(out) == 0 {
			delete(rt.commandWaits, ref)
		} else {
			rt.commandWaits[ref] = out
		}
	}
}

func (rt *Runtime) resumeCommandWaits(ctx context.Context, ev engine.CommandDone) {
	ref := strings.TrimSpace(ev.App + "." + ev.Name)
	rt.mu.Lock()
	waiting := append([]commandWait(nil), rt.commandWaits[ref]...)
	rt.mu.Unlock()
	if len(waiting) == 0 {
		return
	}
	overlay := asMap(ev.Result)
	for k, v := range ev.Args {
		if _, ok := overlay[k]; !ok {
			overlay[k] = v
		}
	}
	for _, w := range waiting {
		if w.orgID != ev.OrgID {
			continue
		}
		if err := rt.finishCommandWait(ctx, w, overlay); err != nil && rt.log != nil {
			rt.log.Error("hold command resume", "run", w.runID, "step", w.stepID, "err", err)
		}
	}
}

func (rt *Runtime) finishCommandWait(ctx context.Context, w commandWait, overlay map[string]any) error {
	run, steps, err := rt.store.GetRun(ctx, w.runID)
	if err != nil {
		rt.unregisterCommandWait(w.runID, w.stepID)
		return err
	}
	var step *Step
	for i := range steps {
		if steps[i].ID == w.stepID {
			step = &steps[i]
			break
		}
	}
	if step == nil || step.Status != StepWaiting {
		rt.unregisterCommandWait(w.runID, w.stepID)
		return nil
	}
	if !overlayMatchesSubjects(run.Context, run.Input, overlay) {
		return nil
	}
	rt.unregisterCommandWait(w.runID, w.stepID)
	if holdEndsInReject(run, overlay) {
		if err := rt.store.MergeRunInput(ctx, run.ID, overlay); err != nil {
			return err
		}
		if err := rt.fail(ctx, run, step, fmt.Errorf("approval rejected")); err != nil {
			return err
		}
		rt.kick()
		return nil
	}
	return rt.resumeWaitingStep(ctx, run.ID, step.ID, map[string]any{"command": w.command}, overlay)
}

// resumeWaitingStep merges overlay into the run input, succeeds one waiting
// step with output, re-syncs input conditions, and wakes the runner. Shared
// by hold-command resumes and task-step decisions; callers validate that the
// step is waiting and handle their own reject/fail branch first.
func (rt *Runtime) resumeWaitingStep(ctx context.Context, runID, stepID string, output, overlay map[string]any) error {
	if len(overlay) > 0 {
		if err := rt.store.MergeRunInput(ctx, runID, overlay); err != nil {
			return err
		}
	}
	run, steps, err := rt.store.GetRun(ctx, runID)
	if err != nil {
		return err
	}
	var step *Step
	for i := range steps {
		if steps[i].ID == stepID {
			step = &steps[i]
			break
		}
	}
	if step == nil {
		return nil
	}
	wait := Step{RunID: run.ID, ID: step.ID, Key: step.Key, Spec: step.Spec}
	if err := rt.succeed(ctx, run, &wait, output); err != nil {
		return err
	}
	run, _, err = rt.store.GetRun(ctx, runID)
	if err != nil {
		return err
	}
	if err := rt.syncInputConditions(ctx, run); err != nil {
		return err
	}
	rt.kick()
	return nil
}

func holdEndsInReject(run Run, overlay map[string]any) bool {
	want := strings.TrimSpace(run.Definition.Record.Reject)
	if want == "" {
		return false
	}
	got := strings.TrimSpace(fmt.Sprint(overlay["status"]))
	return got != "" && got == want
}
