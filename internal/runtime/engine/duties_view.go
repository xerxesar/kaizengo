package engine

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

const (
	autoDutiesLabel      = "Duties"
	autoDutiesLabelKey   = "k.duties.title"
	dutyComponentSuffix = "_duties"
)

func publishDutiesView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:     sc.Name,
		Kind:     views.DutiesView,
		Model:    sc.Model,
		Label:    sc.Label,
		LabelKey: sc.LabelKey,
	}
}

// dutyTargetModels returns models targeted by duty workflow steps in spec:
// the workflow record model of any workflow containing a duty step. Forms
// for these models get an auto-injected Duties pane (like History).
func dutyTargetModels(spec appspec.AppSpec) map[string]bool {
	out := map[string]bool{}
	for _, w := range spec.Workflows {
		model := w.Record.Model
		if model == "" {
			continue
		}
		for _, step := range w.Steps {
			if step.Kind() == appspec.StepDuty {
				out[model] = true
				break
			}
		}
	}
	return out
}
