package appspec

import (
	"testing"
)

func TestExpandPageIncludesNotebookComponents(t *testing.T) {
	spec, err := LoadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var rf *ViewSpec
	for i := range spec.Views {
		if spec.Views[i].Name == "RequestForm" {
			rf = &spec.Views[i]
			break
		}
	}
	if rf == nil {
		t.Fatal("RequestForm view missing")
	}
	ids := map[string]struct{}{}
	for _, c := range rf.Components {
		ids[c.ID] = struct{}{}
	}
	for _, want := range []string{"form", "recent", "request_lines"} {
		if _, ok := ids[want]; !ok {
			t.Fatalf("component %q missing from RequestForm, have %v", want, ids)
		}
	}
	if _, ok := ids["catalog_picker"]; ok {
		t.Fatal("catalog_picker should not be materialized on the page (use: inventory.list)")
	}
}
