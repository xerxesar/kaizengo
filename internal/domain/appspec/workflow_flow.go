package appspec

import (
	"fmt"
	"strings"
)

const (
	EdgeWhenYes      = "yes"
	EdgeWhenNo       = "no"
	EdgeJobRun       = "run"
	EdgeJobRelease   = "release"
	JoinAll          = "all"
	JoinAny          = "any"
	TriggerNode      = "trigger"
)

// WorkflowFlowSpec is optional graph metadata for a workflow.
// When Edges is empty, the runner uses a linear chain in step order (trigger → first step → …).
type WorkflowFlowSpec struct {
	Edges  []WorkflowEdgeSpec       `yaml:"edges,omitempty"`
	Layout map[string]LayoutPoint   `yaml:"layout,omitempty"`
}

// WorkflowEdgeSpec connects two nodes. From is trigger or a step id.
// When labels a condition branch. Input labels a job in-connector (run/release).
type WorkflowEdgeSpec struct {
	From  string `yaml:"from"`
	To    string `yaml:"to"`
	When  string `yaml:"when,omitempty"`
	Input string `yaml:"input,omitempty"`
	// Offsets are editor-only orthogonal routing ([along1, cross, along2]); ignored by the runner.
	Offsets []float64 `yaml:"offsets,omitempty"`
	// Bend is a legacy single waypoint; the editor maps it onto offsets.
	Bend *LayoutPoint `yaml:"bend,omitempty"`
}

// LayoutPoint stores a node position for the editor canvas.
type LayoutPoint struct {
	X float64 `yaml:"x"`
	Y float64 `yaml:"y"`
	W float64 `yaml:"w,omitempty"`
	H float64 `yaml:"h,omitempty"`
	// R is clockwise quarter-turns of connection handles (0–3); editor-only.
	R int `yaml:"r,omitempty"`
	// F swaps yes/no handle placement on a condition node; editor-only.
	F bool `yaml:"f,omitempty"`
}

// DefaultFlow returns a linear trigger → steps chain when no edges are declared.
func DefaultFlow(steps []WorkflowStepSpec) WorkflowFlowSpec {
	out := WorkflowFlowSpec{Edges: make([]WorkflowEdgeSpec, 0, len(steps))}
	if len(steps) == 0 {
		return out
	}
	stepByID := func(id string) WorkflowStepSpec {
		for _, s := range steps {
			if s.ID == id {
				return s
			}
		}
		return WorkflowStepSpec{}
	}
	edge := func(from, to string) WorkflowEdgeSpec {
		e := WorkflowEdgeSpec{From: from, To: to}
		if stepByID(to).Kind() == StepJob {
			e.Input = EdgeJobRun
		}
		return e
	}
	out.Edges = append(out.Edges, edge(TriggerNode, steps[0].ID))
	for i := 1; i < len(steps); i++ {
		out.Edges = append(out.Edges, edge(steps[i-1].ID, steps[i].ID))
	}
	return out
}

// NormalizeJobEdgeInput canonicalizes a job step input connector (run or release).
func NormalizeJobEdgeInput(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" || s == EdgeJobRun {
		return EdgeJobRun
	}
	if s == EdgeJobRelease {
		return EdgeJobRelease
	}
	return ""
}

// ResolvedFlow returns explicit edges or the default linear chain.
func ResolvedFlow(w WorkflowSpec) WorkflowFlowSpec {
	if len(w.Flow.Edges) > 0 {
		return w.Flow
	}
	return DefaultFlow(w.Steps)
}

func validateFlow(w WorkflowSpec) error {
	flow := ResolvedFlow(w)
	stepIDs := map[string]struct{}{}
	stepIsCond := map[string]bool{}
	stepIsJob := map[string]bool{}
	for _, step := range w.Steps {
		stepIDs[step.ID] = struct{}{}
		stepIsCond[step.ID] = step.Kind() == StepCondition
		stepIsJob[step.ID] = step.Kind() == StepJob
	}
	if len(flow.Edges) == 0 {
		return fmt.Errorf("workflow %q: flow has no edges", w.Name)
	}
	for _, edge := range flow.Edges {
		if edge.From != TriggerNode {
			if _, ok := stepIDs[edge.From]; !ok {
				return fmt.Errorf("workflow %q: edge from unknown step %q", w.Name, edge.From)
			}
		}
		if _, ok := stepIDs[edge.To]; !ok {
			return fmt.Errorf("workflow %q: edge to unknown step %q", w.Name, edge.To)
		}
		fromCond := edge.From != TriggerNode && stepIsCond[edge.From]
		toJob := stepIsJob[edge.To]
		when := strings.ToLower(strings.TrimSpace(edge.When))
		switch when {
		case "", EdgeWhenYes, EdgeWhenNo:
		default:
			return fmt.Errorf("workflow %q: edge %s→%s: when must be yes or no", w.Name, edge.From, edge.To)
		}
		if when != "" && !fromCond {
			return fmt.Errorf("workflow %q: edge %s→%s: when applies only on edges leaving a condition", w.Name, edge.From, edge.To)
		}
		inp := NormalizeJobEdgeInput(edge.Input)
		if toJob {
			if inp == "" {
				return fmt.Errorf("workflow %q: edge %s→%s: input must be run or release", w.Name, edge.From, edge.To)
			}
		} else if strings.TrimSpace(edge.Input) != "" {
			return fmt.Errorf("workflow %q: edge %s→%s: input is only for job targets", w.Name, edge.From, edge.To)
		}
	}
	for _, step := range w.Steps {
		join := strings.ToLower(strings.TrimSpace(step.Join))
		if join != "" && join != JoinAll && join != JoinAny {
			return fmt.Errorf("workflow %q step %q: join must be all or any", w.Name, step.ID)
		}
	}
	return nil
}