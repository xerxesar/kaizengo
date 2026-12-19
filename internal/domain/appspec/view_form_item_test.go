package appspec

import (
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

func TestViewFormItemUnmarshalFieldAndHTML(t *testing.T) {
	raw := `
- field: title
  span: 2
  order: 1
- html: br
- html:
    tag: div
    class: max-w-40
    columns: 2
    children:
      - field: amount
        order: 2
      - field: failReceipt
        order: 1
`
	var items []ViewFormItem
	if err := yaml.Unmarshal([]byte(raw), &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 {
		t.Fatalf("items: %d", len(items))
	}
	if items[0].Kind != FormItemField || items[0].Field != "title" || items[0].Span.Int() != 2 {
		t.Fatalf("field: %#v", items[0])
	}
	if items[1].Kind != FormItemHTML || !strings.EqualFold(items[1].HTML, "br") {
		t.Fatalf("html: %#v", items[1])
	}
	if items[2].Kind != FormItemBox || items[2].Tag != "div" || items[2].Class != "max-w-40" {
		t.Fatalf("box: %#v", items[2])
	}
	if len(items[2].Children) != 2 {
		t.Fatalf("children: %#v", items[2].Children)
	}
}

func TestValidateFormGroupFieldsRejectsDuplicateField(t *testing.T) {
	items := []ViewFormItem{
		FormField("title"),
		FormField("title"),
	}
	fields := map[string]struct{}{"title": {}}
	if err := validateFormGroupFields("V", items, fields, map[string]struct{}{}); err == nil {
		t.Fatal("expected duplicate field error")
	}
}