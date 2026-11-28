package workflow

import "testing"

func TestUnwrapRowMapGraphQLShape(t *testing.T) {
	gql := map[string]any{
		"data": map[string]any{
			"procureSubmitRequest": map[string]any{
				"id": "x", "amount": 3, "title": "3", "status": "draft", "failReceipt": false,
			},
		},
	}
	got := unwrapRowMap(gql)
	if got["amount"] != 3 {
		t.Fatalf("amount %v", got["amount"])
	}
}

func TestUnwrapRowMapFlatRecord(t *testing.T) {
	row := map[string]any{"id": "x", "amount": 50}
	got := unwrapRowMap(row)
	if got["amount"] != 50 {
		t.Fatalf("amount %v", got["amount"])
	}
}