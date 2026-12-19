package workflow

import (
	"strings"

	"kaizengo/internal/domain/appspec"
)

type edgeIn struct {
	from  string
	when  string
	input string
}

func incoming(flow appspec.WorkflowFlowSpec) map[string][]edgeIn {
	out := map[string][]edgeIn{}
	for _, e := range flow.Edges {
		when := strings.ToLower(strings.TrimSpace(e.When))
		out[e.To] = append(out[e.To], edgeIn{
			from:  e.From,
			when:  when,
			input: appspec.NormalizeJobEdgeInput(e.Input),
		})
	}
	return out
}

func jobArmIncoming(flow appspec.WorkflowFlowSpec, key string) []edgeIn {
	var run []edgeIn
	for _, in := range incoming(flow)[key] {
		if in.input == appspec.EdgeJobRelease {
			continue
		}
		run = append(run, in)
	}
	return run
}

func jobReleaseIncoming(flow appspec.WorkflowFlowSpec, key string) []edgeIn {
	var release []edgeIn
	for _, in := range incoming(flow)[key] {
		if in.input == appspec.EdgeJobRelease {
			release = append(release, in)
		}
	}
	return release
}

// releaseEdgesReady is true when a job release connector actually fired.
// Dead branches must not disarm a persist job (unlike merge joins, which use edgeSettled).
func releaseEdgesReady(ins []edgeIn, byKey map[string]*Step) bool {
	for _, in := range ins {
		if edgeTaken(in, byKey) {
			return true
		}
	}
	return false
}

func edgesReady(ins []edgeIn, spec appspec.WorkflowStepSpec, byKey map[string]*Step) bool {
	if len(ins) == 0 {
		return false
	}
	allTrigger := true
	for _, in := range ins {
		if in.from != appspec.TriggerNode {
			allTrigger = false
			break
		}
	}
	if allTrigger {
		return true
	}
	mode := joinMode(spec)
	if mode == appspec.JoinAny {
		for _, in := range ins {
			if in.from == appspec.TriggerNode {
				continue
			}
			if edgeTaken(in, byKey) {
				return true
			}
		}
		return false
	}
	for _, in := range ins {
		if in.from == appspec.TriggerNode {
			continue
		}
		if !edgeSettled(in, byKey) {
			return false
		}
	}
	return true
}

func joinMode(spec appspec.WorkflowStepSpec) string {
	j := strings.ToLower(strings.TrimSpace(spec.Join))
	if j == appspec.JoinAny {
		return appspec.JoinAny
	}
	return appspec.JoinAll
}

// stepReady reports whether a pending step can run given current step states.
func stepReady(key string, spec appspec.WorkflowStepSpec, flow appspec.WorkflowFlowSpec, byKey map[string]*Step) bool {
	if spec.Kind() == appspec.StepJob {
		return edgesReady(jobArmIncoming(flow, key), spec, byKey)
	}
	return edgesReady(incoming(flow)[key], spec, byKey)
}

// jobPulseOutEdge is the default out link from a job step (no when label).
// Those targets are fired only by the job scheduler, not by normal graph traversal.
func jobPulseOutEdge(in edgeIn, st *Step) bool {
	return st != nil && st.Spec.Kind() == appspec.StepJob && in.when == ""
}

// edgeTaken is a predecessor that ran and whose condition label matches.
func edgeTaken(in edgeIn, byKey map[string]*Step) bool {
	if in.from == appspec.TriggerNode {
		return true
	}
	st := byKey[in.from]
	if st == nil || st.Status != StepSucceeded {
		return false
	}
	if jobPulseOutEdge(in, st) {
		return false
	}
	return whenMatches(in, st)
}

// edgeSettled is a taken edge, or a predecessor skipped because its branch did not fire.
// join: all uses this so a merge still runs after an exclusive branch is skipped.
func edgeSettled(in edgeIn, byKey map[string]*Step) bool {
	if in.from == appspec.TriggerNode {
		return true
	}
	if edgeDead(in, byKey) {
		if st := byKey[in.from]; jobPulseOutEdge(in, st) {
			return false
		}
		return true
	}
	st := byKey[in.from]
	if st == nil {
		return false
	}
	if st.Status == StepSkipped {
		return true
	}
	if st.Status != StepSucceeded {
		return false
	}
	if jobPulseOutEdge(in, st) {
		return false
	}
	return whenMatches(in, st)
}

func whenMatches(in edgeIn, st *Step) bool {
	if in.when == "" {
		if st.Spec.Kind() == appspec.StepCondition {
			return false
		}
		return true
	}
	result, _ := st.Output["result"].(bool)
	if in.when == appspec.EdgeWhenYes {
		return result
	}
	if in.when == appspec.EdgeWhenNo {
		return !result
	}
	return true
}

// skipInactiveBranches marks pending steps that can no longer be reached.
// A condition only drops its untaken edge. Every later step on that path is
// skipped too, so a wait on the dead branch cannot park the run.
func skipInactiveBranches(def appspec.WorkflowSpec, byKey map[string]*Step) {
	flow := appspec.ResolvedFlow(def)
	ins := incoming(flow)
	for {
		changed := false
		for key, st := range byKey {
			if st.Status != StepPending {
				continue
			}
			edges := ins[key]
			if len(edges) == 0 {
				continue
			}
			dead := true
			for _, in := range edges {
				if !edgeDead(in, byKey) {
					dead = false
					break
				}
			}
			if dead {
				st.Status = StepSkipped
				changed = true
			}
		}
		if !changed {
			return
		}
	}
}

// edgeDead reports that this incoming edge will never fire.
func edgeDead(in edgeIn, byKey map[string]*Step) bool {
	if in.from == appspec.TriggerNode {
		return false
	}
	st := byKey[in.from]
	if st == nil {
		return true
	}
	switch st.Status {
	case StepSkipped, StepFailed:
		return true
	case StepSucceeded:
		if in.when == "" {
			return st.Spec.Kind() == appspec.StepCondition || st.Spec.Kind() == appspec.StepJob
		}
		result, ok := st.Output["result"].(bool)
		if !ok {
			return false
		}
		if in.when == appspec.EdgeWhenYes {
			return !result
		}
		if in.when == appspec.EdgeWhenNo {
			return result
		}
		return false
	default:
		return false
	}
}

func runShouldSucceed(def appspec.WorkflowSpec, steps []Step) bool {
	byKey := indexSteps(steps)
	skipInactiveBranches(def, byKey)
	for _, st := range steps {
		switch st.Status {
		case StepPending, StepLeased, StepWaiting:
			return false
		}
	}
	return true
}

func indexSteps(steps []Step) map[string]*Step {
	out := make(map[string]*Step, len(steps))
	for i := range steps {
		out[steps[i].Key] = &steps[i]
	}
	return out
}

func hasRunnable(def appspec.WorkflowSpec, steps []Step) bool {
	byKey := indexSteps(steps)
	flow := appspec.ResolvedFlow(def)
	for _, step := range def.Steps {
		st := byKey[step.ID]
		if st == nil || st.Status != StepPending {
			continue
		}
		if stepReady(step.ID, step, flow, byKey) {
			return true
		}
	}
	return false
}
