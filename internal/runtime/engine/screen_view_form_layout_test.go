package engine

import (
	"testing"

	"gopkg.in/yaml.v3"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func TestFormLayoutItemsIncludeBreaks(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "procure",
		Models: []appspec.ModelSpec{{
			Name: "purchase_request",
			Fields: []appspec.FieldSpec{
				{Name: "code", Type: "string"},
				{Name: "title", Type: "string"},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "RequestForm", Kind: "form", Model: "purchase_request",
			Components: []appspec.ViewComponentSpec{{
				ID: "form", Kind: "form", Model: "purchase_request",
				FormView: appspec.FormViewLayout{{
					Kind: appspec.FormItemCol,
					Children: []appspec.ViewFormItem{
						appspec.FormField("code"),
						{Kind: appspec.FormItemHTML, HTML: "br"},
						appspec.FormField("title"),
					},
				}},
			}},
		}},
	}
	out := appendDeclaredViews(spec, nil)
	var form views.View
	for _, v := range out {
		if v.Name == "RequestForm.form" && v.Kind == views.FormView {
			form = v
			break
		}
	}
	if len(form.Groups) != 1 || len(form.Groups[0].Items) != 3 {
		t.Fatalf("groups/items: %+v", form.Groups)
	}
	if form.Groups[0].Items[1].Kind != "html" || form.Groups[0].Items[1].HTML != "br" {
		t.Fatalf("break item: %+v", form.Groups[0].Items[1])
	}
}

func TestFormColRowLayoutPublished(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "procure",
		Models: []appspec.ModelSpec{{
			Name: "purchase_request",
			Fields: []appspec.FieldSpec{
				{Name: "code", Type: "string"},
				{Name: "title", Type: "string"},
				{Name: "status", Type: "enum", Values: []string{"draft"}},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "RequestForm", Kind: "form", Model: "purchase_request",
			Components: []appspec.ViewComponentSpec{{
				ID: "form", Kind: "form", Model: "purchase_request",
				FormView: appspec.FormViewLayout{{
					Kind: appspec.FormItemCol,
					Children: []appspec.ViewFormItem{
						{Kind: appspec.FormItemField, ViewColumnSpec: appspec.ViewColumnSpec{Field: "status"}},
						{
							Kind: appspec.FormItemRow,
							Children: []appspec.ViewFormItem{
								appspec.FormField("code"),
								appspec.FormField("title"),
							},
						},
					},
				}},
			}},
		}},
	}
	out := appendDeclaredViews(spec, nil)
	var form views.View
	for _, v := range out {
		if v.Name == "RequestForm.form" && v.Kind == views.FormView {
			form = v
			break
		}
	}
	if form.Groups[0].Layout != "col" || len(form.Groups[0].Items) != 2 {
		t.Fatalf("group: %+v", form.Groups[0])
	}
	if form.Groups[0].Items[0].Kind != "field" || form.Groups[0].Items[0].FieldKey != "status" {
		t.Fatalf("expected status first: %+v", form.Groups[0].Items[0])
	}
	var row *views.FormItem
	for i := range form.Groups[0].Items {
		if form.Groups[0].Items[i].Kind == "row" {
			row = &form.Groups[0].Items[i]
			break
		}
	}
	if row == nil || len(row.Children) != 2 {
		t.Fatalf("row: %+v", form.Groups[0].Items)
	}
}

func TestFormViewYamlOverlayPublishesLayout(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "procure",
		Models: []appspec.ModelSpec{{
			Name: "purchase_request",
			Fields: []appspec.FieldSpec{
				{Name: "title", Type: "string"},
				{Name: "status", Type: "enum", Values: []string{"draft", "done"}},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "RequestForm",
			Components: []appspec.ViewComponentSpec{{
				ID: "form", Kind: "form", Model: "purchase_request",
				FormView: appspec.FormViewLayout{{
					Kind: appspec.FormItemCol,
					Children: []appspec.ViewFormItem{{
						Kind: appspec.FormItemField,
						ViewColumnSpec: appspec.ViewColumnSpec{
							Field: "status", Widget: "status",
						},
					}},
				}},
			}},
		}},
	}
	out := appendDeclaredViews(spec, nil)
	var form views.View
	for _, v := range out {
		if v.Name == "RequestForm.form" && v.Kind == views.FormView {
			form = v
			break
		}
	}
	if form.Fields[0].Key != "status" || form.Fields[0].Widget != "status" {
		t.Fatalf("fields: %+v", form.Fields)
	}
	if len(form.Groups) != 1 || form.Groups[0].Items[0].FieldKey != "status" {
		t.Fatalf("layout: %+v", form.Groups[0].Items)
	}
}

func TestFormItemLayoutPropsPublishedForGroupAndChildren(t *testing.T) {
	var group appspec.ViewFormItem
	raw := `
group:
  span: 1/3
  class: "min-w-[16rem] flex-1"
  labelKey: demo.form.wide
  col:
    - { field: status, span: 1/2, class: "w-full" }
`
	if err := yaml.Unmarshal([]byte(raw), &group); err != nil {
		t.Fatal(err)
	}
	out := formItemFromSpec(group, formItemCtx{})
	if out.Kind != "group" || out.SpanTrack != "1/3" || out.Class != "min-w-[16rem] flex-1" {
		t.Fatalf("group item: %+v", out)
	}
	if len(out.Children) != 1 || out.Children[0].SpanTrack != "1/2" || out.Children[0].Class != "w-full" {
		t.Fatalf("child item: %+v", out.Children)
	}
}
