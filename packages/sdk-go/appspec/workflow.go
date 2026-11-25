package appspec

import (
	"fmt"
	"strings"
)

const (
	StepNotify   = "notify"
	StepApproval = "approval"
	StepCommand  = "command"
	StepQuery    = "query"
)

// WorkflowSpec is a durable process owned by one app.
// Steps call commands and queries by name. They do not call Go functions.
type WorkflowSpec struct {
	Name    string              `yaml:"name"`
	Trigger WorkflowTriggerSpec `yaml:"trigger"`
	Steps   []WorkflowStepSpec  `yaml:"steps"`
}

// WorkflowTriggerSpec starts a run after a command succeeds.
// Command is app.command, or a command name in this app.
type WorkflowTriggerSpec struct {
	Command string `yaml:"command"`
}

// WorkflowStepSpec is one ackable unit of work.
// Args values are literals, or paths: $.input.field and $.steps.stepId.field.
type WorkflowStepSpec struct {
	ID        string         `yaml:"id"`
	Type      string         `yaml:"type"` // notify | approval | command | query
	To        string         `yaml:"to,omitempty"`
	Assignees string         `yaml:"assignees,omitempty"`
	Command   string         `yaml:"command,omitempty"`
	Query     string         `yaml:"query,omitempty"`
	Message   string         `yaml:"message,omitempty"`
	Args      map[string]any `yaml:"args,omitempty"`
}

// TriggerRef resolves the command that starts this workflow.
func (w WorkflowSpec) TriggerRef(owner string) string {
	return qualifyRef(owner, w.Trigger.Command)
}

// OpRef resolves a step's command or query.
func (s WorkflowStepSpec) OpRef(owner string) string {
	switch s.Type {
	case StepCommand:
		return qualifyRef(owner, s.Command)
	case StepQuery:
		return qualifyRef(owner, s.Query)
	default:
		return ""
	}
}

func qualifyRef(owner, ref string) string {
	ref = strings.TrimSpace(ref)
	if ref == "" || strings.Contains(ref, ".") {
		return ref
	}
	return owner + "." + ref
}

func validateWorkflows(s AppSpec) error {
	seen := map[string]struct{}{}
	for _, w := range s.Workflows {
		if !fieldNameRe.MatchString(w.Name) {
			return fmt.Errorf("workflow %q: invalid name", w.Name)
		}
		if _, ok := seen[w.Name]; ok {
			return fmt.Errorf("duplicate workflow %q", w.Name)
		}
		seen[w.Name] = struct{}{}
		if strings.TrimSpace(w.Trigger.Command) == "" {
			return fmt.Errorf("workflow %q: trigger.command is required", w.Name)
		}
		if err := validateOpRef(w.Trigger.Command); err != nil {
			return fmt.Errorf("workflow %q: trigger.command: %w", w.Name, err)
		}
		if len(w.Steps) == 0 {
			return fmt.Errorf("workflow %q: at least one step is required", w.Name)
		}
		steps := map[string]struct{}{}
		for _, step := range w.Steps {
			if !fieldNameRe.MatchString(step.ID) {
				return fmt.Errorf("workflow %q step %q: invalid id", w.Name, step.ID)
			}
			if _, ok := steps[step.ID]; ok {
				return fmt.Errorf("workflow %q: duplicate step %q", w.Name, step.ID)
			}
			steps[step.ID] = struct{}{}
			switch step.Type {
			case StepNotify:
				if strings.TrimSpace(step.To) == "" {
					return fmt.Errorf("workflow %q step %q: to is required", w.Name, step.ID)
				}
			case StepApproval:
				if strings.TrimSpace(step.Assignees) == "" {
					return fmt.Errorf("workflow %q step %q: assignees is required", w.Name, step.ID)
				}
			case StepCommand:
				if err := validateOpRef(step.Command); err != nil {
					return fmt.Errorf("workflow %q step %q: command: %w", w.Name, step.ID, err)
				}
			case StepQuery:
				if err := validateOpRef(step.Query); err != nil {
					return fmt.Errorf("workflow %q step %q: query: %w", w.Name, step.ID, err)
				}
			default:
				return fmt.Errorf("workflow %q step %q: type must be notify, approval, command, or query", w.Name, step.ID)
			}
		}
	}
	return nil
}

func validateOpRef(ref string) error {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return fmt.Errorf("name is required")
	}
	app, name, ok := strings.Cut(ref, ".")
	if !ok {
		if !fieldNameRe.MatchString(ref) {
			return fmt.Errorf("invalid name %q", ref)
		}
		return nil
	}
	if !nameRe.MatchString(app) || !fieldNameRe.MatchString(name) || strings.Contains(name, ".") {
		return fmt.Errorf("invalid ref %q", ref)
	}
	return nil
}
