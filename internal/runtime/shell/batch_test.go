package shell

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

type batchExec struct {
	query string
	vars  map[string]any
}

func (f *batchExec) Exec(_ context.Context, query string, vars map[string]any) (map[string]any, error) {
	f.query = query
	f.vars = vars
	return map[string]any{
		"platformSaveBatch": `{"parent":{"id":"pr-1","title":"Pumps"},"line":{"id":"line-1"}}`,
	}, nil
}

func TestBatchRunsAtomicSaveWithRefs(t *testing.T) {
	ex := &batchExec{}
	line := `batch '[{"key":"parent","field":"procure.submitRequest","args":{"title":"Pumps","amount":1200}},` +
		`{"field":"procure.createPurchaseRequestLine","args":{"requestId":{"$ref":"parent.id"},"quantity":2}}]'`
	res := Run(context.Background(), ex, line)
	if !res.OK {
		t.Fatalf("batch failed: %+v", res)
	}
	if !strings.Contains(ex.query, "platformSaveBatch(changes: $changes)") {
		t.Fatalf("query = %q", ex.query)
	}
	changes, ok := ex.vars["changes"].([]any)
	if !ok || len(changes) != 2 {
		t.Fatalf("changes = %#v", ex.vars["changes"])
	}
	first, _ := changes[0].(map[string]any)
	second, _ := changes[1].(map[string]any)
	if first["field"] != "procure.submitRequest" || first["key"] != "parent" {
		t.Fatalf("first change = %#v", first)
	}
	if args, _ := first["args"].(string); !strings.Contains(args, `"title":"Pumps"`) {
		t.Fatalf("first args = %q", first["args"])
	}
	if second["field"] != "procure.createPurchaseRequestLine" || second["key"] != nil {
		t.Fatalf("second change = %#v", second)
	}
	if args, _ := second["args"].(string); !strings.Contains(args, `"$ref":"parent.id"`) {
		t.Fatalf("second args = %q", second["args"])
	}
	data, ok := res.Data.(map[string]any)
	if !ok {
		t.Fatalf("data = %#v", res.Data)
	}
	parent, _ := data["parent"].(map[string]any)
	if parent["id"] != "pr-1" {
		t.Fatalf("parent data = %#v", parent)
	}
}

func TestBatchSupportsHeredocAndArgsStrings(t *testing.T) {
	ex := &batchExec{}
	line := "batch <<EOF\n" +
		`[{"field":"procure.submitRequest","args":"{\"title\":\"Pumps\"}"},` +
		`{"field":"procure.createPurchaseRequestLine"}]` + "\nEOF"
	res := Run(context.Background(), ex, line)
	if !res.OK {
		t.Fatalf("batch failed: %+v", res)
	}
	changes, _ := ex.vars["changes"].([]any)
	if len(changes) != 2 {
		t.Fatalf("changes = %#v", changes)
	}
	second, _ := changes[1].(map[string]any)
	if args, _ := second["args"].(string); args != "{}" {
		t.Fatalf("second args = %q", second["args"])
	}
}

func TestBatchRejectsInvalidInput(t *testing.T) {
	ex := &batchExec{}
	for _, line := range []string{
		"batch",
		"batch not-json",
		`batch '[42]'`,
		`batch '[{"args":{}}]'`,
		`batch '[{"field":"x","args":"not-json"}]'`,
		`batch '[{"field":"x","key":42}]'`,
	} {
		if res := Run(context.Background(), ex, line); res.OK {
			t.Errorf("Run(%q) succeeded: %#v", line, res)
		}
	}
}

func TestBatchResultJSONIsStable(t *testing.T) {
	ex := &batchExec{}
	res := Run(context.Background(), ex, `batch '[{"field":"a.b"}]'`)
	if !res.OK {
		t.Fatal(res.Output)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(res.Output), &parsed); err != nil {
		t.Fatalf("output is not JSON: %v\n%s", err, res.Output)
	}
	if _, ok := parsed["parent"]; !ok {
		t.Fatalf("output = %s", res.Output)
	}
}
