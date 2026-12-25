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

func TestViewFormItemAutocompleteMetadata(t *testing.T) {
	raw := `
- { field: ownerId, widget: relation, autocomplete: true, candidateMode: shadow, autoCompleteFields: [code, id] }
- { field: status, autocomplete: true }
`
	var items []ViewFormItem
	if err := yaml.Unmarshal([]byte(raw), &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 {
		t.Fatalf("items: %d", len(items))
	}
	if !items[0].Autocomplete || items[0].CandidateMode != "shadow" {
		t.Fatalf("autocomplete metadata: %#v", items[0])
	}
	if len(items[0].AutoCompleteFields) != 2 || items[0].AutoCompleteFields[0] != "code" || items[0].AutoCompleteFields[1] != "id" {
		t.Fatalf("autoCompleteFields: %#v", items[0].AutoCompleteFields)
	}
	if !items[1].Autocomplete || items[1].CandidateMode != "" || len(items[1].AutoCompleteFields) != 0 {
		t.Fatalf("default autocomplete metadata: %#v", items[1])
	}
	out, err := yaml.Marshal(items)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(out), "candidateMode: shadow") ||
		!strings.Contains(string(out), "autocomplete: true") ||
		!strings.Contains(string(out), "autoCompleteFields") {
		t.Fatalf("marshal missing autocomplete metadata: %s", out)
	}
	if err := validateFormItemLayout(ViewFormItem{
		Kind:           FormItemField,
		ViewColumnSpec: ViewColumnSpec{Field: "status", CandidateMode: "popup"},
	}); err == nil {
		t.Fatal("expected invalid candidateMode error")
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

func TestViewGroupFullWidthOption(t *testing.T) {
	raw := `
- group:
    labelKey: demo.form.wide
    fullWidth: true
    col:
      - { field: title }
- group:
    labelKey: demo.form.compact
    col:
      - { field: title }
- group:
    width: full
    col:
      - { field: title }
`
	var items []ViewFormItem
	if err := yaml.Unmarshal([]byte(raw), &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 {
		t.Fatalf("items: %d", len(items))
	}
	if !items[0].FullWidth || items[1].FullWidth || !items[2].FullWidth {
		t.Fatalf("fullWidth flags: %v %v %v", items[0].FullWidth, items[1].FullWidth, items[2].FullWidth)
	}
	out, err := yaml.Marshal(items)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(out), "fullWidth: true") {
		t.Fatalf("marshal missing fullWidth: %s", out)
	}
	var round []ViewFormItem
	if err := yaml.Unmarshal(out, &round); err != nil {
		t.Fatal(err)
	}
	if !round[0].FullWidth || round[1].FullWidth {
		t.Fatalf("round-trip flags: %v %v", round[0].FullWidth, round[1].FullWidth)
	}
}

func TestFormLayoutPropsOnAnyChild(t *testing.T) {
	raw := `
- group:
    span: 1/3
    class: "min-w-[16rem] flex-1"
    labelKey: demo.form.wide
    col:
      - { field: title, span: 1/2, class: "w-full md:w-1/2" }
- row:
    span: 2/3
    class: "grid grid-cols-2"
    items:
      - { field: amount, class: "col-span-1" }
- notebook:
    span: 2
    class: "col-span-full"
    tabs:
      - labelKey: demo.tab.first
        col:
          - { field: note }
`
	var items []ViewFormItem
	if err := yaml.Unmarshal([]byte(raw), &items); err != nil {
		t.Fatal(err)
	}
	if len(items) != 3 {
		t.Fatalf("items: %d", len(items))
	}
	if items[0].Kind != FormItemGroup || items[0].Span.String() != "1/3" || items[0].Class != "min-w-[16rem] flex-1" {
		t.Fatalf("group layout: %#v", items[0])
	}
	if len(items[0].Children) != 1 || items[0].Children[0].Span.String() != "1/2" || items[0].Children[0].Class != "w-full md:w-1/2" {
		t.Fatalf("group child layout: %#v", items[0].Children)
	}
	if items[1].Kind != FormItemRow || items[1].Span.String() != "2/3" || items[1].Class != "grid grid-cols-2" {
		t.Fatalf("row layout: %#v", items[1])
	}
	if len(items[1].Children) != 1 || items[1].Children[0].Class != "col-span-1" {
		t.Fatalf("row child layout: %#v", items[1].Children)
	}
	if items[2].Kind != FormItemNotebook || items[2].Span.String() != "2" || items[2].Class != "col-span-full" {
		t.Fatalf("notebook layout: %#v", items[2])
	}
	out, err := yaml.Marshal(items)
	if err != nil {
		t.Fatal(err)
	}
	var round []ViewFormItem
	if err := yaml.Unmarshal(out, &round); err != nil {
		t.Fatal(err)
	}
	if round[0].Span.String() != "1/3" || round[0].Class != "min-w-[16rem] flex-1" {
		t.Fatalf("group round-trip: %s", out)
	}
	if round[1].Span.String() != "2/3" || round[1].Class != "grid grid-cols-2" {
		t.Fatalf("row round-trip: %s", out)
	}
	if len(round[0].Children) != 1 || round[0].Children[0].Class != "w-full md:w-1/2" {
		t.Fatalf("child round-trip: %s", out)
	}
}
