package engine

import "testing"

func TestResolveBatchValueReferences(t *testing.T) {
	results := map[string]any{
		"parent": Record{"id": "parent-1", "meta": map[string]any{"code": "BH/00001"}},
	}
	input := map[string]any{
		"boreholeId": map[string]any{"$ref": "parent.id"},
		"code":       map[string]any{"$ref": "parent.meta.code"},
		"lines": []any{
			map[string]any{"parentId": map[string]any{"$ref": "parent.id"}},
		},
	}
	resolved, err := resolveBatchValue(input, results)
	if err != nil {
		t.Fatal(err)
	}
	out := resolved.(map[string]any)
	if out["boreholeId"] != "parent-1" || out["code"] != "BH/00001" {
		t.Fatalf("resolved = %#v", out)
	}
	lines := out["lines"].([]any)
	if lines[0].(map[string]any)["parentId"] != "parent-1" {
		t.Fatalf("lines = %#v", lines)
	}
}

func TestParseBatchChangesParsesJSONArgs(t *testing.T) {
	changes, err := parseBatchChanges([]any{
		map[string]any{
			"key":   "parent",
			"field": "minesCreateBorehole",
			"args":  `{"holeNumber":"BH-1","depth":12.5}`,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(changes) != 1 || changes[0].key != "parent" || changes[0].field != "minesCreateBorehole" {
		t.Fatalf("changes = %#v", changes)
	}
	args := changes[0].args.(map[string]any)
	if args["holeNumber"] != "BH-1" || args["depth"] != 12.5 {
		t.Fatalf("args = %#v", args)
	}
}
