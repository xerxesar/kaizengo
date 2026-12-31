package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func TestProcureRequestFormNotebookComponentsPublished(t *testing.T) {
	spec, err := appspec.LoadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	catalog := viewCatalog(nil, spec)
	names := map[string]views.Kind{}
	for _, v := range catalog {
		names[v.Name] = v.Kind
	}
	if names["RequestForm.request_lines"] != views.ListView {
		t.Fatalf("missing RequestForm.request_lines, catalog=%v", names)
	}

	var form views.View
	for _, v := range catalog {
		if v.Name == "RequestForm.form" && v.Kind == views.FormView {
			form = v
			break
		}
	}
	if len(form.Groups) == 0 {
		t.Fatal("RequestForm.form has no groups")
	}
	var notebook *views.FormItem
	for i := range form.Groups[0].Items {
		if form.Groups[0].Items[i].Kind == "notebook" {
			notebook = &form.Groups[0].Items[i]
			break
		}
	}
	if notebook == nil {
		t.Fatal("notebook missing from RequestForm.form")
	}
	var linesTab, catalogTab *views.FormItem
	for i := range notebook.Children {
		tab := &notebook.Children[i]
		if tab.LabelKey == "procure.tab.lines" {
			linesTab = tab
		}
		if tab.LabelKey == "procure.tab.catalog" {
			catalogTab = tab
		}
	}
	if linesTab == nil || linesTab.ComponentApp != "procure" || linesTab.ComponentView != "RequestForm.request_lines" {
		t.Fatalf("lines tab: %+v", linesTab)
	}
	if catalogTab == nil || catalogTab.ComponentApp != "inventory" || catalogTab.ComponentView != "CatalogList.list" {
		t.Fatalf("catalog tab: %+v", catalogTab)
	}
}
