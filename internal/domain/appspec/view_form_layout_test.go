package appspec

import (
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

func TestViewFormColRowUnmarshal(t *testing.T) {
	raw := `
col:
  - { field: status, widget: status, span: 100% }
  - row:
    - { field: code, span: 1/3, order: 2 }
    - { field: title, span: 2/3, order: 3 }
  - { field: amount, span: 1/2 }
  - { field: failReceipt, span: 30% }
`
	var group ViewGroupSpec
	if err := yaml.Unmarshal([]byte(raw), &group); err != nil {
		t.Fatal(err)
	}
	items := group.LayoutItems()
	if len(items) != 4 {
		t.Fatalf("items len = %d", len(items))
	}
	if items[0].Kind != FormItemField || items[0].Field != "status" || items[0].Span.String() != "100%" {
		t.Fatalf("status: %+v", items[0])
	}
	if items[1].Kind != FormItemRow || len(items[1].Children) != 2 {
		t.Fatalf("row: %+v", items[1])
	}
	if items[1].Children[0].Span.String() != "1/3" || items[1].Children[1].Span.String() != "2/3" {
		t.Fatalf("row spans: %+v", items[1].Children)
	}
	if items[2].Span.String() != "1/2" || items[3].Span.String() != "30%" {
		t.Fatalf("tail spans: %q %q", items[2].Span.String(), items[3].Span.String())
	}
	SortFormItems(items)
	if items[0].Field != "status" || items[1].Kind != FormItemRow {
		t.Fatalf("after sort: status first, row second; got %+v then %+v", items[0], items[1])
	}
	round, err := yaml.Marshal(map[string]any{"col": items})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(round), "row:") || !strings.Contains(string(round), "100%") {
		t.Fatalf("round-trip: %s", round)
	}
}
