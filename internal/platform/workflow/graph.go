package workflow

import (
	"strings"

	"kaizengo/packages/sdk-go/appspec"
)

type edgeIn struct {
	from string
	when string
}

func incoming(flow appspec.WorkflowFlowSpec) map[string][]edgeIn {
	out := map[string][]edgeIn{}
	for _, e := range flow.Edges {
		when := strings.ToLower(strings.TrimSpace(e.When))
		out[e.To] = append(out[e.To], edgeIn{from: e.From, when: when})
	}
	return out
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
	ins := incoming(flow)[key]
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
		// A skipped branch is not a reason to start. One edge must actually complete.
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

// edgeTaken is a predecessor that ran and whose condition label matches.
func edgeTaken(in edgeIn, byKey map[string]*Step) bool {
	if in.from == appspec.TriggerNode {
		return true
	}
	st := byKey[in.from]
	if st == nil || st.Status != StepSucceeded {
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
// skipped too, so a hold on the dead branch cannot park the run.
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
			return st.Spec.Kind() == appspec.StepCondition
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
