package maps

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestMapsSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}

	if len(spec.Models) != 1 || spec.Models[0].Name != "attachment" {
		t.Fatalf("models = %+v", spec.Models)
	}

	fields := map[string]struct{}{}

	for _, field := range spec.Models[0].Fields {
		fields[field.Name] = struct{}{}
	}

	for _, name := range []string{
		"mapKey", "name", "kind", "format", "sourceName", "data",
		"pointCount", "north", "south", "east", "west", "color", "shape", "visible", "sequence",
	} {
		if _, ok := fields[name]; !ok {
			t.Fatalf("attachment field %q missing", name)
		}
	}

	if len(spec.Queries) != 2 || len(spec.Commands) != 3 {
		t.Fatalf("queries = %+v commands = %+v", spec.Queries, spec.Commands)
	}
}
