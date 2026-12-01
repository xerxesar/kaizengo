package engine

import (
	"os"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestMergeWorkflowsDocumentKeepsModels(t *testing.T) {
	doc := `
name: procure
title: Purchasing
summary: Purchase requests
models:
  - name: purchase_request
    fields:
      - { name: title, type: string, required: true }
queries:
  - { name: purchaseRequests, list: purchase_request }
commands:
  - { name: submitRequest, create: purchase_request }
workflows:
  - name: old
    trigger: { command: submitRequest }
    steps:
      - { id: note, type: notify, to: role:manager, message: old }
`
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: note, type: notify, to: role:manager, message: hello }
`
	out, err := mergeWorkflowsDocument(doc, next)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "purchase_request") || !strings.Contains(out, "purchaseRequests") {
		t.Fatalf("model section lost:\n%s", out)
	}
	if strings.Contains(out, "message: old") {
		t.Fatalf("old workflow kept:\n%s", out)
	}
	if !strings.Contains(out, "message: hello") {
		t.Fatalf("new workflow missing:\n%s", out)
	}
}

func TestMergeWorkflowsIgnoresInvalidWorkflowsOnTip(t *testing.T) {
	doc := `
name: procure
title: Purchasing
summary: Purchase requests
models:
  - name: purchase_request
    fields:
      - { name: title, type: string, required: true }
workflows:
  - name: purchaseApproval
    trigger: { command: submitRequest }
    steps:
      - { id: notifyRoutine, type: event, to: role:manager, message: old schema }
`
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: notifyRoutine, type: notify, to: role:manager, message: fixed }
`
	if _, err := mergeWorkflowsDocument(doc, next); err != nil {
		t.Fatal(err)
	}
}

func TestProcureWorkflowParses(t *testing.T) {
	b, err := os.ReadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	spec, err := appspec.Parse(b)
	if err != nil {
		t.Fatal(err)
	}
	if err := spec.Validate(); err != nil {
		t.Fatal(err)
	}
	if len(spec.Workflows) != 1 || spec.Workflows[0].Steps[0].Type != "condition" {
		t.Fatalf("workflow %+v", spec.Workflows)
	}
}
