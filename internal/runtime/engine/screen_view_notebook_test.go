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
	if names["PurchaseOrderList"] != views.ScreenView || names["RequisitionList"] != views.ScreenView || names["GoodsReceiptList"] != views.ScreenView {
		t.Fatalf("missing action screens, catalog=%v", names)
	}
	for _, want := range []string{"PurchaseOrderList.orders", "RequisitionList.requisitions", "GoodsReceiptList.receipts", "VendorList.vendors"} {
		if names[want] != views.ListView {
			t.Fatalf("missing %s list, catalog=%v", want, names)
		}
	}
	if names["PurchaseOrderForm.order_form"] != views.FormView {
		t.Fatalf("missing PurchaseOrderForm.order_form, catalog=%v", names)
	}
}
