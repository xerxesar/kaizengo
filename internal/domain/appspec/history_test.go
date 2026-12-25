package appspec_test

import (
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestHistoryOptionsParseAndRoundTrip(t *testing.T) {
	raw := `
name: demo
title: Demo
summary: History options
models:
  - name: parent
    history: false
    fields:
      - { name: title, type: string }
      - { name: secret, type: string, history: false }
`
	spec, err := appspec.Parse([]byte(raw))
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Models) != 1 {
		t.Fatalf("models = %+v", spec.Models)
	}
	model := spec.Models[0]
	if model.HistoryEnabled() {
		t.Fatal("model history should be disabled")
	}
	fieldByKey := map[string]appspec.FieldSpec{}
	for _, field := range model.Fields {
		fieldByKey[field.Name] = field
	}
	if !fieldByKey["title"].HistoryEnabled() {
		t.Fatal("title history should remain enabled")
	}
	if fieldByKey["secret"].HistoryEnabled() {
		t.Fatal("secret history should be disabled")
	}

	doc, err := appspec.MarshalDomain(spec)
	if err != nil {
		t.Fatal(err)
	}
	text := string(doc)
	if !strings.Contains(text, "history: false") {
		t.Fatalf("marshaled domain missing history flags:\n%s", text)
	}
	round, err := appspec.Parse(doc)
	if err != nil {
		t.Fatal(err)
	}
	if round.Models[0].HistoryEnabled() {
		t.Fatalf("model history flag lost in round trip: %+v", round.Models[0])
	}
	for _, field := range round.Models[0].Fields {
		if field.Name == "secret" && field.HistoryEnabled() {
			t.Fatalf("field history flag lost in round trip: %+v", field)
		}
	}
}
