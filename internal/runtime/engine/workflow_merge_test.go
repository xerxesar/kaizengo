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
      - { id: note, type: notify, to: role:admin, message: old }
`
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: note, type: notify, to: role:admin, message: hello }
`
	out, err := mergeWorkflowsDocument(doc, next, nil)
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
      - { id: notifyRoutine, type: event, to: role:admin, message: old schema }
`
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: notifyRoutine, type: notify, to: role:admin, message: fixed }
`
	if _, err := mergeWorkflowsDocument(doc, next, nil); err != nil {
		t.Fatal(err)
	}
}

func TestMergeWorkflowsDeleteIgnoresInvalidUnrelatedTipWorkflow(t *testing.T) {
	code, err := os.ReadFile("../../../apps/procure/app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	codeSpec, err := appspec.Parse(code)
	if err != nil {
		t.Fatal(err)
	}
	doc := `
name: procure
title: Purchasing
summary: Purchase requests
depends: [core, identity, auth, permissions, workflow, inventory, billing]
models:
  - name: purchase_request
    fields:
      - { name: title, type: string, required: true }
commands:
  - { name: submitRequest, create: purchase_request }
workflows:
  - name: purchaseApproval
    trigger: { command: submitRequest }
    steps:
      - { id: notifyHigh, type: hold, signal: approval }
  - name: approvalReminder
    trigger: { schedule: "0 9 * * 1", as: role:admin }
    steps:
      - { id: remind, type: notify, to: role:admin, message: reminder }
`
	// Editor save after deleting approvalReminder but purchaseApproval still broken in draft.
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: notifyHigh, type: hold, signal: approval }
`
	out, err := mergeWorkflowsDocument(doc, next, &codeSpec)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out, "approvalReminder") {
		t.Fatalf("deleted workflow still present:\n%s", out)
	}
	if !strings.Contains(out, "waitApprove") || strings.Contains(out, "signal: approval") {
		t.Fatalf("expected code purchaseApproval, got:\n%s", out)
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
      - { id: note, type: notify, to: role:admin, message: keep }
commands:
  - { name: submitRequest, create: purchase_request }
`
	next := `
- name: nudgePending
  schedule: "0 9 * * 1-5"
  to: role:admin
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
	if len(spec.Workflows) != 1 || spec.Workflows[0].Name != "purchaseApproval" || spec.Workflows[0].Steps[0].Type != "condition" {
		t.Fatalf("workflow %+v", spec.Workflows)
	}
}

func TestMergeWorkflowsChangedInvalidTaskRefSurfacesError(t *testing.T) {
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
      - { id: qc, type: task, name: Purchase Approval }
`
	codeDoc := `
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
      - { id: qc, type: task, name: Purchase Approval }
`
	codeSpec, err := appspec.Parse([]byte(codeDoc))
	if err != nil {
		t.Fatal(err)
	}
	// User switched the step to a named task reference but left inline
	// escalation in place: invalid, and changed vs tip, so it must error
	// instead of silently keeping the code workflow.
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - id: qc
      type: task
      task: Inventory QC
      escalation: { afterMinutes: 30 }
`
	_, err = mergeWorkflowsDocument(doc, next, &codeSpec)
	if err == nil {
		t.Fatal("expected validation error for changed invalid workflow")
	}
	if !strings.Contains(err.Error(), "referenced task") {
		t.Fatalf("error should name the task rule, got: %v", err)
	}
}

func TestMergeWorkflowsStaleUnchangedInvalidFlowSubstituted(t *testing.T) {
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
      - { id: notifyHigh, type: hold, signal: approval }
`
	codeDoc := `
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
      - { id: notifyHigh, type: notify, to: role:admin, message: from code }
`
	codeSpec, err := appspec.Parse([]byte(codeDoc))
	if err != nil {
		t.Fatal(err)
	}
	// Editor snapshot left the stale invalid flow unchanged: substitute code.
	next := `
- name: purchaseApproval
  trigger: { command: submitRequest }
  steps:
    - { id: notifyHigh, type: hold, signal: approval }
`
	out, err := mergeWorkflowsDocument(doc, next, &codeSpec)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "from code") || strings.Contains(out, "signal: approval") {
		t.Fatalf("expected code substitution, got:\n%s", out)
	}
}
