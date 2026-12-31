package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func TestProcureGeneratedViewsPublished(t *testing.T) {
	spec, err := appspec.LoadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	catalog := viewCatalog(nil, spec)
	names := map[string]views.Kind{}
	for _, v := range catalog {
		names[v.Name] = v.Kind
	}
	for _, want := range []string{"PurchaseRequisitionList", "PurchaseOrderList", "GoodsReceiptList", "VendorList"} {
		if names[want] != views.ListView {
			t.Fatalf("missing generated %s list, catalog=%v", want, names)
		}
	}
	if names["PurchaseOrderForm"] != views.FormView {
		t.Fatalf("missing generated PurchaseOrderForm, catalog=%v", names)
	}
}
