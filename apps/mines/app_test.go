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
		"BatchForm", "RockList", "ElementList", "SamplingTypeList", "MinesMap",
	} {
		if _, ok := pages[want]; !ok {
			t.Fatalf("page %q missing", want)
		}
	}

	if len(spec.Menus) != 1 {
		t.Fatalf("menus = %+v, want exploration root", spec.Menus)
	}
	root := spec.Menus[0]
	if root.ID != "exploration" || len(root.Children) != 5 {
		t.Fatalf("exploration menu = %+v, want 5 entries", root)
	}
	for i, want := range []string{"map", "boreholes", "drilling", "samples", "coding"} {
		if root.Children[i].ID != want {
			t.Fatalf("menu entry %d = %q, want %q", i, root.Children[i].ID, want)
		}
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
