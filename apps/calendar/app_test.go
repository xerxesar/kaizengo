package calendar

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestCalendarSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}

	if len(spec.Models) != 1 || spec.Models[0].Name != "task" {
		t.Fatalf("models = %+v", spec.Models)
	}

	fields := map[string]struct{}{}
	for _, field := range spec.Models[0].Fields {
		fields[field.Name] = struct{}{}
	}
	for _, name := range []string{
		"name", "description", "startAt", "endAt", "allDay",
		"targetApp", "targetModel", "targetRecordId", "targetLabel",
	} {
		if _, ok := fields[name]; !ok {
			t.Fatalf("task field %q missing", name)
		}
	}

	if len(spec.Queries) != 2 || len(spec.Commands) != 3 {
		t.Fatalf("queries = %+v commands = %+v", spec.Queries, spec.Commands)
	}

	var page *appspec.ViewSpec
	for i := range spec.Views {
		if spec.Views[i].Name == "Calendar" {
			page = &spec.Views[i]
			break
		}
	}
	if page == nil {
		t.Fatalf("Calendar page missing: %+v", spec.Views)
	}
	var collection *appspec.ViewComponentSpec
	for i := range page.Components {
		if page.Components[i].ID == "task_collection" {
			collection = &page.Components[i]
			break
		}
	}
	if collection == nil || collection.DefaultView != "calendar" || collection.Calendar == nil {
		t.Fatalf("calendar collection binding missing: %+v", page.Components)
	}
	if collection.Calendar.StartField != "startAt" || collection.Calendar.TitleField != "name" {
		t.Fatalf("calendar fields = %+v", collection.Calendar)
	}
	for _, view := range []string{"calendar", "kanban", "table"} {
		found := false
		for _, mode := range collection.Views {
			if mode == view {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("collection views %v missing %q", collection.Views, view)
		}
	}
}
