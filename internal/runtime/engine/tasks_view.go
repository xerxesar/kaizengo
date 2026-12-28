package engine

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

const (
	autoTasksLabel      = "Tasks"
	autoTasksLabelKey   = "k.tasks.title"
	taskComponentSuffix = "_tasks"
)

func publishTasksView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:     sc.Name,
		Kind:     views.TasksView,
		Model:    sc.Model,
		Label:    sc.Label,
		LabelKey: sc.LabelKey,
	}
}

// taskTargetModels returns models targeted by task workflow steps in spec:
// the workflow record model of any workflow containing a task step. Forms
// for these models get an auto-injected Tasks pane (like History).
func taskTargetModels(spec appspec.AppSpec) map[string]bool {
	out := map[string]bool{}
	for _, w := range spec.Workflows {
		model := w.Record.Model
		if model == "" {
			continue
		}
		for _, step := range w.Steps {
			if step.Kind() == appspec.StepTask {
				out[model] = true
				break
			}
		}
	}
	return out
}
