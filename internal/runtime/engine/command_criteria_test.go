package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestEnforceCommandCriteria(t *testing.T) {
	criteria := appspec.WorkflowCriteria(`[["status","=","approval"]]`)
	rec := Record{"status": "approval"}
	if err := enforceCommandCriteria(criteria, rec, "org", "user"); err != nil {
		t.Fatal(err)
	}
	rec["status"] = "draft"
	if err := enforceCommandCriteria(criteria, rec, "org", "user"); err == nil {
		t.Fatal("expected criteria mismatch")
	}
}
