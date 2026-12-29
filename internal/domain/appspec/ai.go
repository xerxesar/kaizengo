package appspec

// AISpec is optional app-level guidance for the AI assistant, declared under
// `ai:` in app.yaml. It is scoped to the app/model and injected into the
// assistant's live workspace context.
type AISpec struct {
	Instructions string            `yaml:"instructions,omitempty"`
	Examples     []string          `yaml:"examples,omitempty"`
	Guardrails   []string          `yaml:"guardrails,omitempty"`
	Glossary     map[string]string `yaml:"glossary,omitempty"`
	Skills       []AISkillSpec     `yaml:"skills,omitempty"`
}

// AISkillSpec is an app-provided skill the assistant loads on demand through
// the skill_load tool when its description/when matches the task.
type AISkillSpec struct {
	Name         string `yaml:"name"`
	Description  string `yaml:"description,omitempty"`
	When         string `yaml:"when,omitempty"`
	Instructions string `yaml:"instructions"`
}
