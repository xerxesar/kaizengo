package appspec

import (
	"strings"
	"testing"
)

func TestParseLifecycleSpec(t *testing.T) {
	spec, err := Parse([]byte(`
name: demo
title: Demo
summary: Demo lifecycle
models:
  - name: order
    fields:
      - { name: title, type: string, editableIn: [draft] }
      - name: status
        type: enum
        readonly: true
        required: true
        default: draft
        values: [draft, active, done]
        lifecycle:
          transitions:
            - { id: activate, from: [draft], to: [active], command: activateOrder }
            - { id: complete, from: [active], to: [done], system: true }
commands:
  - name: activateOrder
    args:
      - { name: id, type: string, required: true }
      - { name: status, type: enum, required: true, values: [active] }
    returns: order
workflows:
  - name: orderFlow
    trigger: { command: activateOrder }
    record:
      model: order
      statusField: status
      done: done
    steps:
      - { id: notify, type: notify, to: role:admin, message: done }
`))
	if err != nil {
		t.Fatal(err)
	}

	model := spec.Models[0]
	field, ok := model.LifecycleField()
	if !ok || field.Name != "status" {
		t.Fatalf("lifecycle field = %+v ok=%v", field, ok)
	}

	transition, ok := field.TransitionForCommand("activateOrder")
	if !ok || transition.Key() != "activate" || !transition.AllowsTo("active") {
		t.Fatalf("transition = %+v ok=%v", transition, ok)
	}

	if !field.AllowsTransition("active", "done") {
		t.Fatal("system transition active -> done should be allowed")
	}
}

func TestValidateLifecycleRejectsBadTransitions(t *testing.T) {
	cases := []struct {
		name string
		spec string
		want string
	}{
		{
			name: "unknown target state",
			spec: lifecycleSpec(`
            - { id: activate, from: [draft], to: [missing], command: activateOrder }`),
			want: "unknown state",
		},
		{
			name: "duplicate command",
			spec: lifecycleSpec(`
            - { id: activate, from: [draft], to: [active], command: activateOrder }
            - { id: activateAgain, from: [active], to: [draft], command: activateOrder }`),
			want: "duplicate command",
		},
		{
			name: "target outside command arg values",
			spec: lifecycleSpec(`
            - { id: activate, from: [draft], to: [active, done], command: activateOrder }`),
			want: "not allowed by command",
		},
		{
			name: "unknown command",
			spec: lifecycleSpec(`
            - { id: activate, from: [draft], to: [active], command: missingOrder }`),
			want: "unknown command",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Parse([]byte(tc.spec))
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want substring %q", err, tc.want)
			}
		})
	}
}

func TestValidateLifecycleEditableInRequiresStates(t *testing.T) {
	spec := lifecycleSpec(`
            - { id: activate, from: [draft], to: [active], command: activateOrder }`)
	spec = strings.Replace(spec, "editableIn: [draft]", "editableIn: [missing]", 1)

	_, err := Parse([]byte(spec))
	if err == nil || !strings.Contains(err.Error(), "editableIn has unknown state") {
		t.Fatalf("err = %v", err)
	}
}

func TestValidateWorkflowStatusMustBeLifecycleTarget(t *testing.T) {
	spec := lifecycleSpec(`
            - { id: activate, from: [draft], to: [active], command: activateOrder }`)
	spec += `
workflows:
  - name: orderFlow
    trigger: { command: activateOrder }
    record:
      model: order
      statusField: status
      done: done
    steps:
      - { id: notify, type: notify, to: role:admin, message: done }
`
	_, err := Parse([]byte(spec))
	if err == nil || !strings.Contains(err.Error(), "not a lifecycle transition target") {
		t.Fatalf("err = %v", err)
	}
}

func lifecycleSpec(transitions string) string {
	return `
name: demo
title: Demo
summary: Demo lifecycle
models:
  - name: order
    fields:
      - { name: title, type: string, editableIn: [draft] }
      - name: status
        type: enum
        readonly: true
        required: true
        default: draft
        values: [draft, active, done]
        lifecycle:
          transitions:` + transitions + `
commands:
  - name: activateOrder
    args:
      - { name: id, type: string, required: true }
      - { name: status, type: enum, required: true, values: [active] }
    returns: order
`
}
