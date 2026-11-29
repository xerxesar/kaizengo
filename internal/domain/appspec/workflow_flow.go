package appspec

import (
	"fmt"
	"strings"
)

const (
	EdgeWhenYes = "yes"
	EdgeWhenNo  = "no"
	JoinAll     = "all"
	JoinAny     = "any"
	TriggerNode = "trigger"
)

// WorkflowFlowSpec is optional graph metadata for a workflow.
// When Edges is empty, the runner uses a linear chain in step order (trigger → first step → …).
type WorkflowFlowSpec struct {
	Edges  []WorkflowEdgeSpec `yaml:"edges,omitempty"`
	Layout map[string]LayoutPoint `yaml:"layout,omitempty"`
}

// WorkflowEdgeSpec connects two nodes. From is trigger or a step id. When labels a condition branch.
type WorkflowEdgeSpec struct {
	From string `yaml:"from"`
	To   string `yaml:"to"`
	When string `yaml:"when,omitempty"`
}

// LayoutPoint stores a node position for the editor canvas.
type LayoutPoint struct {
	X float64 `yaml:"x"`
	Y float64 `yaml:"y"`
}

// DefaultFlow returns a linear trigger → steps chain when no edges are declared.
func DefaultFlow(steps []WorkflowStepSpec) WorkflowFlowSpec {
	out := WorkflowFlowSpec{Edges: make([]WorkflowEdgeSpec, 0, len(steps))}
	if len(steps) == 0 {
		return out
	}
	out.Edges = append(out.Edges, WorkflowEdgeSpec{From: TriggerNode, To: steps[0].ID})
	for i := 1; i < len(steps); i++ {
		out.Edges = append(out.Edges, WorkflowEdgeSpec{From: steps[i-1].ID, To: steps[i].ID})
	}
	return out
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
	for _, step := range w.Steps {
		stepIDs[step.ID] = struct{}{}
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
		switch strings.ToLower(strings.TrimSpace(edge.When)) {
		case "", EdgeWhenYes, EdgeWhenNo:
		default:
			return fmt.Errorf("workflow %q: edge %s→%s: when must be yes or no", w.Name, edge.From, edge.To)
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