package appspec

import "testing"

func TestDecodeAppAISpec(t *testing.T) {
	spec, err := decode([]byte(`
name: demo
title: Demo
ai:
  instructions: Confirm before writing.
  examples:
    - Show open requests.
  guardrails:
    - Never delete approved records.
  glossary:
    PR: purchase request
  skills:
    - name: create-request
      description: Create a request
      when: The user creates a request
      instructions: Use batch for parent and lines.
`), "", "")
	if err != nil {
		t.Fatal(err)
	}
	if spec.AI.Instructions != "Confirm before writing." ||
		len(spec.AI.Examples) != 1 ||
		len(spec.AI.Guardrails) != 1 ||
		spec.AI.Glossary["PR"] != "purchase request" ||
		len(spec.AI.Skills) != 1 ||
		spec.AI.Skills[0].Name != "create-request" {
		t.Fatalf("AI spec = %#v", spec.AI)
	}
}
