package workflow

import (
	"context"

	"kaizengo/internal/domain/appspec"
)

func (rt *Runtime) tryReleaseJobs(ctx context.Context) error {
	runs, err := rt.store.ListRuns(ctx, "")
	if err != nil {
		return err
	}
	for _, run := range runs {
		if !runActive(run.Status) {
			continue
		}
		if err := rt.releaseJobsForRun(ctx, run); err != nil {
			return err
		}
	}
	return nil
}

func (rt *Runtime) releaseJobsForRun(ctx context.Context, run Run) error {
	_, steps, err := rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return err
	}
	flow := appspec.ResolvedFlow(run.Definition)
	byKey := indexSteps(steps)
	for i := range steps {
		st := &steps[i]
		if st.Spec.Kind() != appspec.StepJob || st.Status != StepWaiting {
			continue
		}
		release := jobReleaseIncoming(flow, st.Key)
		if !releaseEdgesReady(release, byKey) {
			continue
		}
		if jr := rt.jobsRuntime(); jr != nil {
			_ = jr.Disarm(ctx, run.ID, st.Key)
			_ = jr.DismissWorkflowRuns(ctx, run.ID)
		}
		if err := rt.succeed(ctx, run, st, map[string]any{"released": "connector"}); err != nil {
			return err
		}
		rt.kick()
	}
	return nil
}