package appspec

import "testing"

func TestResolvePageComponentUseSetsSourceComponent(t *testing.T) {
	spec, err := LoadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	expanded, err := ResolvePageComponentUses(spec, "../../../apps")
	if err != nil {
		t.Fatal(err)
	}
	pc, ok := PageComponentByID(expanded.PageComponents, "catalog_picker")
	if !ok {
		t.Fatal("catalog_picker missing")
	}
	if pc.SourceApp != "inventory" || pc.SourceComponent != "list" {
		t.Fatalf("catalog_picker source = %q.%q", pc.SourceApp, pc.SourceComponent)
	}
	if CatalogViewForComponent(expanded.Pages, "catalog_picker") != "" {
		t.Fatal("catalog_picker should not be menu-mounted")
	}
	inv, err := LoadFile("../../../apps/inventory/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if got := CatalogViewForComponent(inv.Pages, "list"); got != "CatalogList.list" {
		t.Fatalf("inventory list catalog = %q", got)
	}
}
