package ai

import (
	"encoding/json"
	"strings"
	"testing"

	"kaizengo/internal/runtime/engine"
)

func TestModelToolOutputCompactsDuplicateOutput(t *testing.T) {
	out := toolOutput{
		OK:     true,
		Output: "ASCII table duplicate",
		Data:   []map[string]any{{"id": "1", "name": "A"}},
	}
	var decoded map[string]any
	if err := json.Unmarshal(modelToolOutputRaw(out), &decoded); err != nil {
		t.Fatal(err)
	}
	if _, has := decoded["output"]; has {
		t.Fatalf("model JSON should omit duplicate output when data exists: %#v", decoded)
	}
	if _, has := decoded["data"]; !has {
		t.Fatalf("model JSON should keep data: %#v", decoded)
	}

	failed := toolOutput{OK: false, Output: "error: missing required arg id", Error: "missing required arg id"}
	if err := json.Unmarshal(modelToolOutputRaw(failed), &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded["error"] != "missing required arg id" {
		t.Fatalf("failure error should be preserved: %#v", decoded)
	}

	batch := toolOutput{
		OK:      true,
		Results: []platformCommandResult{{Line: "query x", OK: true, Output: "table", Data: map[string]any{"rows": 1}}},
	}
	if err := json.Unmarshal(modelToolOutputRaw(batch), &decoded); err != nil {
		t.Fatal(err)
	}
	results, _ := decoded["results"].([]any)
	if len(results) != 1 {
		t.Fatalf("batch results missing: %#v", decoded)
	}
	item, _ := results[0].(map[string]any)
	if _, has := item["output"]; has {
		t.Fatalf("batch item output should be omitted when data exists: %#v", item)
	}

	download := toolOutput{OK: true, Output: "csv", Data: map[string]any{
		"action": map[string]any{"type": "download", "filename": "x.csv", "content": "very long csv"},
	}}
	raw := string(modelToolOutputRaw(download))
	if strings.Contains(raw, "very long csv") {
		t.Fatalf("download content should not be sent to model: %s", raw)
	}
	if !strings.Contains(raw, "x.csv") {
		t.Fatalf("download metadata should remain: %s", raw)
	}
}

func TestCatalogSearchHelpers(t *testing.T) {
	op := engine.Operation{
		App: "mines", Kind: engine.KindQuery, Name: "boreholes", Model: "borehole",
		ReturnFields: []string{"id", "code", "name", "notes", "authorId", "salesforceIds", "depth", "state", "createdAt"},
	}
	fields := catalogSearchFields(op)
	joined := strings.Join(fields, ",")
	for _, want := range []string{"id", "code", "name", "notes", "depth", "state"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("search fields missing %s: %v", want, fields)
		}
	}
	for _, unwanted := range []string{"authorId", "salesforceIds", "createdAt"} {
		if strings.Contains(joined, unwanted) {
			t.Fatalf("search fields should skip %s: %v", unwanted, fields)
		}
	}

	hit, ok := catalogRecordHit(op, "mines.borehole", map[string]any{
		"id": "b1", "code": "BH/00059", "name": "BH0066", "notes": "powder hole", "state": "draft",
	}, []string{"bh0066"})
	if !ok {
		t.Fatal("record should produce a hit")
	}
	if hit["title"] != "BH0066" || hit["collection"] != "mines.borehole" || hit["id"] != "b1" {
		t.Fatalf("unexpected hit: %#v", hit)
	}
	if score, _ := hit["score"].(float64); score <= 0 {
		t.Fatalf("matching title should score > 0: %#v", hit)
	}
	tokens := catalogSearchTokens("BH/00059")
	if len(tokens) != 2 || tokens[0] != "bh" || tokens[1] != "00059" {
		t.Fatalf("tokens = %v", tokens)
	}
}
