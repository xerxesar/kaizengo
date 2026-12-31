package mines

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestMinesSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}

	for _, command := range spec.Commands {
		if command.Name == "seedExplorationDemo" {
			t.Fatal("seedExplorationDemo command should not exist")
		}
	}

	wantModels := []string{
		"sampling_type", "sample_origin", "rock", "veinlet", "alteration",
		"mineral", "color", "element", "unit", "borehole", "drilling",
		"drilling_line", "stop", "log", "log_mineralization", "sample",
		"sample_result", "batch",
	}
	if len(spec.Models) != len(wantModels) {
		t.Fatalf("models = %d, want %d", len(spec.Models), len(wantModels))
	}
	for i, want := range wantModels {
		if spec.Models[i].Name != want {
			t.Fatalf("model %d = %q, want %q", i, spec.Models[i].Name, want)
		}
	}

	pages := map[string]struct{}{}
	for _, p := range spec.Pages {
		pages[p.Name] = struct{}{}
	}
	for _, want := range []string{
		"BoreholeList", "BoreholeForm", "DrillingList", "DrillingForm",
		"StopList", "StopForm", "SampleList", "SampleForm", "BatchList",
		"BatchForm", "RockList", "ElementList", "SamplingTypeList", "MinesOverview",
	} {
		if _, ok := pages[want]; !ok {
			t.Fatalf("page %q missing", want)
		}
	}

	var overviewView *appspec.ViewSpec
	for i := range spec.Views {
		if spec.Views[i].Name == "MinesOverview" {
			overviewView = &spec.Views[i]
			break
		}
	}
	if overviewView == nil || len(overviewView.Components) != 5 {
		t.Fatalf("MinesOverview components = %+v, want 5 overview cards", overviewView)
	}
	for _, component := range overviewView.Components {
		if component.Kind != "overview" || component.Overview == nil {
			t.Fatalf("overview component = %+v", component)
		}
	}

	if len(spec.Menus) != 1 {
		t.Fatalf("menus = %+v, want exploration root", spec.Menus)
	}
	root := spec.Menus[0]
	if root.ID != "exploration" || len(root.Children) != 5 {
		t.Fatalf("exploration menu = %+v, want 5 entries", root)
	}
	for i, want := range []string{"overview", "borehole_list", "drilling", "samples", "coding"} {
		if root.Children[i].ID != want {
			t.Fatalf("menu entry %d = %q, want %q", i, root.Children[i].ID, want)
		}
	}
	if root.Children[0].View != "MinesOverview" {
		t.Fatalf("overview menu view = %q, want MinesOverview", root.Children[0].View)
	}
	if got := len(root.Children[2].Children); got != 2 {
		t.Fatalf("drilling menu children = %d, want 2", got)
	}
	if got := len(root.Children[3].Children); got != 2 {
		t.Fatalf("samples menu children = %d, want 2", got)
	}
	if got := len(root.Children[4].Children); got != 9 {
		t.Fatalf("coding menu children = %d, want 9", got)
	}
}
