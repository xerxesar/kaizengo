package appspec

import (
	"testing"

	"gopkg.in/yaml.v3"
)

func TestParseScreenViewResizableRow(t *testing.T) {
	raw := `
name: RequestForm
view:
  row:
    resizable: true
    items:
      - component: form
        span: 5
      - component: recent
        span: 3
components:
  - id: form
    kind: form
    model: purchase_request
  - id: recent
    kind: collection
    model: purchase_request
`
	var v ViewSpec
	if err := yaml.Unmarshal([]byte(raw), &v); err != nil {
		t.Fatal(err)
	}
	if v.Layout.Direction != "row" || !v.Layout.Resizable || len(v.Layout.Items) != 2 {
		t.Fatalf("layout: %+v", v.Layout)
	}
	if v.Layout.Items[0].Component != "form" || v.Layout.Items[0].Span != 5 {
		t.Fatalf("form slot: %+v", v.Layout.Items[0])
	}
}

func TestParseScreenViewRowSequence(t *testing.T) {
	raw := `
name: Board
view:
  col:
    - component: composer
      size: auto
    - component: board
      size: 1fr
components:
  - id: composer
    kind: form
    model: greeting
  - id: board
    kind: collection
    model: greeting
`
	var v ViewSpec
	if err := yaml.Unmarshal([]byte(raw), &v); err != nil {
		t.Fatal(err)
	}
	if v.Layout.Direction != "column" || len(v.Layout.Items) != 2 {
		t.Fatalf("layout: %+v", v.Layout)
	}
}
