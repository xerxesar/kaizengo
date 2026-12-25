package appspec

import (
	"testing"

	"gopkg.in/yaml.v3"
)

func TestWorkflowCriteriaUnmarshalYAMLSequence(t *testing.T) {
	const fragment = `
steps:
  - id: step5
    type: condition
    field: $.input.amount
    op: gte
    value: "100"
    criteria:
      - - $.input.amount
        - gte
        - "100"
`
	var doc struct {
		Steps []WorkflowStepSpec `yaml:"steps"`
	}
	if err := yaml.Unmarshal([]byte(fragment), &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Steps) != 1 {
		t.Fatalf("steps: %d", len(doc.Steps))
	}
	step := doc.Steps[0]
	if !step.Criteria.Active() {
		t.Fatal("expected active criteria")
	}
	raw := string(step.Criteria.Raw())
	if raw == "" || raw == "null" {
		t.Fatalf("criteria raw: %q", raw)
	}
}
