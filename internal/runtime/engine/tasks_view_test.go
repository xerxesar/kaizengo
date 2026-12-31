package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func TestPublishTasksView(t *testing.T) {
	sc := appspec.ViewSpec{
		Name:  "RequestForm.tasks",
		Kind:  "tasks",
		Model: "purchase_request",
	}
	spec := appspec.AppSpec{Models: []appspec.ModelSpec{{Name: "purchase_request"}}}
	out := publishLayout(spec, nil, sc)
	if len(out) != 1 || out[0].Kind != views.TasksView || out[0].Model != "purchase_request" {
		t.Fatalf("out = %+v", out)
	}
}
