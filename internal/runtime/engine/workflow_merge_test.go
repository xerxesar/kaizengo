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

func TestMergeJobsDocumentKeepsWorkflows(t *testing.T) {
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
      - { id: note, type: notify, to: role:manager, message: keep }
commands:
  - { name: submitRequest, create: purchase_request }
`
	next := `
- name: nudgePending
  schedule: "0 9 * * 1-5"
  to: role:manager
  message: Still waiting
`
	out, err := mergeJobsDocument(doc, next)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "purchaseApproval") || !strings.Contains(out, "message: keep") {
		t.Fatalf("workflow section lost:\n%s", out)
	}
	if !strings.Contains(out, "nudgePending") {
		t.Fatalf("job missing:\n%s", out)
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
	if len(spec.Workflows) != 2 || spec.Workflows[0].Name != "purchaseApproval" || spec.Workflows[0].Steps[0].Type != "condition" {
		t.Fatalf("workflow %+v", spec.Workflows)
	}
	if len(spec.Jobs) != 1 || spec.Jobs[0].Kind() != "notify" {
		t.Fatalf("jobs %+v", spec.Jobs)
	}
}
