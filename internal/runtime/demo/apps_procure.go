package demo

import "fmt"

func demoPurchaseRequestKey(i int) string { return fmt.Sprintf("purchase-request-%03d", i) }
func demoPurchaseRequestID(e *env, i int) string {
	return e.id("procure", "purchase_request", demoPurchaseRequestKey(i))
}

func demoPurchaseLineKey(i int) string { return fmt.Sprintf("purchase-line-%03d", i) }

func seedProcure(e *env) error {
	requests := e.count(15)
	statuses := []string{"draft", "inprogress", "inprogress", "done", "rejected", "failed"}
	titles := []string{
		"Drill Bits and Core Trays", "Camp Supplies and PPE", "Assay Laboratory Reagents",
		"Field Vehicle Fuel", "Survey Equipment", "Sample Bags and Tags",
		"Water Pumps", "Safety Helmets", "GPS Units", "Field Radios",
		"Core Boxes", "Solar Chargers", "Drilling Mud", "PVC Casing", "First Aid Kits",
	}
	for i := 0; i < requests; i++ {
		status := e.pick(statuses, i)
		fields := map[string]any{
			"code":        fmt.Sprintf("DEMO-%s-PR-%04d", e.orgTag, i+1),
			"title":       fmt.Sprintf("Demo Purchase Request %02d — %s", i+1, e.pick(titles, i)),
			"amount":      100 + (i*137)%5000,
			"failReceipt": i%7 == 0,
			"status":      status,
		}
		if status != "draft" {
			fields["workflowRunId"] = demoRunID(e, i%e.count(8))
		}
		if _, err := e.ensure("procure", "purchase_request", demoPurchaseRequestKey(i), fields); err != nil {
			return err
		}
	}

	lineCount := e.count(30)
	for i := 0; i < lineCount; i++ {
		requestIdx := i / 2
		requestID := demoPurchaseRequestID(e, requestIdx)
		catalogID := e.id("inventory", "catalog_item", demoCatalogItemKey(i%e.count(25)))
		if _, err := e.ensure("procure", "purchase_request_line", demoPurchaseLineKey(i), map[string]any{
			"requestId":     requestID,
			"catalogItemId": catalogID,
			"quantity":      1 + i%5,
			"description":   fmt.Sprintf("Demo purchase line %02d for request %02d", i+1, requestIdx+1),
		}); err != nil {
			return err
		}
	}
	e.note("seeded demo purchase requests and lines")
	return nil
}
