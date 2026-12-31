package appspec

import (
	"strings"
	"testing"
)

func taskWorkflowYAML(step string) []byte {
	return []byte(`name: demo
title: Demo
summary: Duty step validation
workflows:
  - name: review
    trigger: { command: start }
    steps:
      - id: qc
` + step + `
`)
}

func TestValidateTaskStepInlineConfig(t *testing.T) {
	valid := `
        type: duty
        name: Inventory QC
        dutyKind: quality_control
        escalation:
          afterMinutes: 30
          repeatMinutes: 15
          max: 2
          to: role:manager
          level: warning
        onEscalate:
          - action: notify
            to: role:admin
            message: overdue
            level: critical
`
	if _, err := Parse(taskWorkflowYAML(valid)); err != nil {
		t.Fatalf("valid duty step: %v", err)
	}
	cases := map[string]string{
		"missing name and ref": `
        type: duty
`,
		"both ref and name": `
        type: duty
        duty: Inventory QC
        name: Inline
`,
		"inline escalation on reference": `
        type: duty
        duty: Inventory QC
        escalation: { afterMinutes: 10 }
`,
		"inline kind on reference": `
        type: duty
        duty: Inventory QC
        dutyKind: review
`,
		"repeat without after": `
        type: duty
        name: Inventory QC
        escalation: { repeatMinutes: 10 }
`,
		"unknown duty kind": `
        type: duty
        name: Inventory QC
        dutyKind: teleport
`,
		"notify without to": `
        type: duty
        name: Inventory QC
        onEscalate:
          - action: notify
            message: hi
`,
		"unknown trigger event action": `
        type: duty
        name: Inventory QC
        onApprove:
          - action: explode
`,
	}
	for name, step := range cases {
		if _, err := Parse(taskWorkflowYAML(step)); err == nil {
			t.Fatalf("%s: expected validation error", name)
		}
	}
}

func TestValidateTaskStepReferenceAndActions(t *testing.T) {
	if _, err := Parse(taskWorkflowYAML(`
        type: duty
        duty: Inventory QC
`)); err != nil {
		t.Fatalf("reference: %v", err)
	}
	for _, kind := range DutyKinds {
		if _, err := Parse(taskWorkflowYAML(`
        type: duty
        name: Review Item
        dutyKind: ` + kind + `
`)); err != nil {
			t.Fatalf("kind %s: %v", kind, err)
		}
	}
	if _, err := Parse(taskWorkflowYAML(`
        type: duty
        name: Inventory QC
        onRequest:
          - action: workflow
            workflow: automation.followUp
`)); err != nil {
		t.Fatalf("workflow action: %v", err)
	}
	_, err := Parse(taskWorkflowYAML(`
        type: duty
        name: Inventory QC
        onRequest:
          - action: workflow
            workflow: followUp
`))
	if err == nil || !strings.Contains(err.Error(), "app.workflow") {
		t.Fatalf("expected qualified workflow ref error, got %v", err)
	}
}
