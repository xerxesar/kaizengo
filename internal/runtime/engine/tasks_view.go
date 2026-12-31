package engine

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

// publishTasksView is the related-tasks pane for the Calendar app's task records.
func publishTasksView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:     sc.Name,
		Kind:     views.TasksView,
		Model:    sc.Model,
		Label:    sc.Label,
		LabelKey: sc.LabelKey,
	}
}
