package workflow

import (
	"context"
	"fmt"
)

// Dismiss stops a run: disarms jobs and holds, skips active steps, marks run inbox read.
// Idempotent when the run is already terminal.
func (rt *Runtime) Dismiss(ctx context.Context, orgID, runID string) (Run, error) {
	run, _, err := rt.store.GetRun(ctx, runID)
	if err != nil {
		return Run{}, err
	}
	if orgID != "" && run.OrgID != orgID {
		return Run{}, fmt.Errorf("workflow run %s not found", runID)
	}
	if runTerminal(run.Status) {
		return run, nil
	}
	rt.unregisterCommandWaitsForRun(runID)
	rt.cancelRunDuties(ctx, run)
	rt.disarmRunJobs(ctx, runID)
	const msg = "dismissed"
	if err := rt.store.CancelActiveSteps(ctx, runID, RunDismissed, msg); err != nil {
		return Run{}, err
	}
	_ = rt.store.MarkRunInboxRead(ctx, run.OrgID, runID)
	run, _, err = rt.store.GetRun(ctx, runID)
	if err != nil {
		return Run{}, err
	}
	return run, nil
}

func runTerminal(status string) bool {
	switch status {
	case RunSucceeded, RunFailed, RunDismissed:
		return true
	default:
		return false
	}
}

func runActive(status string) bool {
	return status == RunRunning || status == RunWaiting
}

func (rt *Runtime) unregisterCommandWaitsForRun(runID string) {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	if rt.commandWaits == nil {
		return
	}
	for ref, list := range rt.commandWaits {
		out := list[:0]
		for _, w := range list {
			if w.runID == runID {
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
