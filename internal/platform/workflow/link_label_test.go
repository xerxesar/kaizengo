package workflow

import (
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestCleanLinkLabel(t *testing.T) {
	if got := CleanLinkLabel("<nil>"); got != "" {
		t.Fatalf("got %q", got)
	}
	if got := CleanLinkLabel(" PR/00001 "); got != "PR/00001" {
		t.Fatalf("got %q", got)
	}
}

func TestLinksForRunLabelFromInput(t *testing.T) {
	input := map[string]any{"id": "r1", "title": "Laptop"}
	run := Run{
		App: "procure",
		Definition: appspec.WorkflowSpec{
			Record: appspec.WorkflowRecordSpec{Model: "purchase_request"},
		},
		Input:   input,
		Context: initialRunContext("procure", appspec.WorkflowRecordSpec{Model: "purchase_request"}, input),
	}
	links := LinksForRun(run)
	if len(links) != 1 || links[0].Label != "Laptop" {
		t.Fatalf("links=%+v", links)
	}
}