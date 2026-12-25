package appspec

import (
	"testing"

	"gopkg.in/yaml.v3"
)

func TestProcureRequestFormView(t *testing.T) {
	raw := `
view:
  col:
    - { field: status, widget: status, span: 100% }
    - group:
        labelKey: procure.form.request
        col:
          - row:
              - { field: code, span: 1/3 }
              - { field: title, span: 2/3 }
          - { field: failReceipt, span: 30% }
    - group:
        - { field: amount, span: 1/2 }
`
	var block struct {
		View FormViewLayout `yaml:"view"`
	}
	if err := yaml.Unmarshal([]byte(raw), &block); err != nil {
		t.Fatal(err)
	}
	if len(block.View) != 1 || block.View[0].Kind != FormItemCol {
		t.Fatalf("root: %+v", block.View)
	}
	kids := block.View[0].Children
	if len(kids) != 3 || kids[0].Field != "status" {
		t.Fatalf("col children: %+v", kids)
	}
	if kids[1].Kind != FormItemGroup || kids[1].LabelKey != "procure.form.request" {
		t.Fatalf("labeled group: %+v", kids[1])
	}
	if kids[2].Kind != FormItemGroup || kids[2].Children[0].Field != "amount" {
		t.Fatalf("amount group: %+v", kids[2])
	}
	mode, root := block.View.RootItems()
	if mode != "col" || len(root) != 3 {
		t.Fatalf("root items: mode=%q n=%d", mode, len(root))
	}
}
