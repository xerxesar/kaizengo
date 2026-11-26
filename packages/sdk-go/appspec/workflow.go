package appspec

import (
	"fmt"
	"strings"
)

const (
	// General step kinds. notify/approval/yield are accepted spellings.
	StepEvent   = "event"
	StepHold    = "hold"
	StepCommand = "command"
	StepQuery   = "query"

	StepNotify   = "notify"   // event
	StepYield    = "yield"    // hold
	StepApproval = "approval" // hold with signal approval

	SignalApproval = "approval"
	SignalResume   = "resume"
)

// WorkflowSpec is a durable process owned by one app.
// Steps call commands and queries by name. They do not call Go functions.
type WorkflowSpec struct {
	Name    string              `yaml:"name"`
	Trigger WorkflowTriggerSpec `yaml:"trigger"`
	Record  WorkflowRecordSpec  `yaml:"record,omitempty"`
	Steps   []WorkflowStepSpec  `yaml:"steps"`
}

// WorkflowRecordSpec writes the run back onto a business record.
// ID is read from the trigger result (`id`). Status values are the model's enum.
type WorkflowRecordSpec struct {
	Model       string `yaml:"model,omitempty"`
	StatusField string `yaml:"statusField,omitempty"`
	RunField    string `yaml:"runField,omitempty"`
	Start       string `yaml:"start,omitempty"`
	Done        string `yaml:"done,omitempty"`
	Fail        string `yaml:"fail,omitempty"`
	Reject      string `yaml:"reject,omitempty"`
}

// WorkflowTriggerSpec starts a run after a command succeeds.
// Command is app.command, or a command name in this app.
type WorkflowTriggerSpec struct {
	Command string `yaml:"command"`
}

// WorkflowStepSpec is one ackable unit of work.
// Type is event, hold, command, or query.
// A hold pauses the run. signal approval waits for approved or rejected.
// signal resume (the default) continues when an assignee releases it.
// yield is a hold. notify is an event. approval is a hold with signal approval.
// Args values are literals, or paths: $.input.field and $.steps.stepId.field.
type WorkflowStepSpec struct {
	ID        string         `yaml:"id"`
	Type      string         `yaml:"type"`
	Signal    string         `yaml:"signal,omitempty"`
	To        string         `yaml:"to,omitempty"`
	Assignees string         `yaml:"assignees,omitempty"`
	Command   string         `yaml:"command,omitempty"`
	Query     string         `yaml:"query,omitempty"`
	Message   string         `yaml:"message,omitempty"`
	Status    string         `yaml:"status,omitempty"`
	Args      map[string]any `yaml:"args,omitempty"`
}

// Kind maps spellings onto event, hold, command, or query.
func (s WorkflowStepSpec) Kind() string {
	switch strings.ToLower(strings.TrimSpace(s.Type)) {
	case StepNotify, StepEvent:
		return StepEvent
	case StepApproval, StepYield, StepHold:
		return StepHold
	case StepCommand:
		return StepCommand
	case StepQuery:
		return StepQuery
	default:
		return strings.ToLower(strings.TrimSpace(s.Type))
	}
}

// HoldSignal is how a hold is released. approval accepts rejected. resume does not.
func (s WorkflowStepSpec) HoldSignal() string {
	if s.Kind() != StepHold {
		return ""
	}
	switch strings.ToLower(strings.TrimSpace(s.Signal)) {
	case SignalApproval:
		return SignalApproval
	case SignalResume:
		return SignalResume
	case "":
		if strings.EqualFold(strings.TrimSpace(s.Type), StepApproval) {
			return SignalApproval
		}
		return SignalResume
	default:
		return strings.ToLower(strings.TrimSpace(s.Signal))
	}
}

// TriggerRef resolves the command that starts this workflow.
func (w WorkflowSpec) TriggerRef(owner string) string {
	return qualifyRef(owner, w.Trigger.Command)
}

// OpRef resolves a step's command or query.
func (s WorkflowStepSpec) OpRef(owner string) string {
	switch s.Kind() {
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
		if model := strings.TrimSpace(w.Record.Model); model != "" && !nameRe.MatchString(model) {
			return fmt.Errorf("workflow %q: invalid record model %q", w.Name, model)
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
			switch step.Kind() {
			case StepEvent:
				if strings.TrimSpace(step.To) == "" {
					return fmt.Errorf("workflow %q step %q: to is required", w.Name, step.ID)
				}
			case StepHold:
				if strings.TrimSpace(step.Assignees) == "" {
					return fmt.Errorf("workflow %q step %q: assignees is required", w.Name, step.ID)
				}
				if sig := step.HoldSignal(); sig != SignalApproval && sig != SignalResume {
					return fmt.Errorf("workflow %q step %q: signal must be approval or resume", w.Name, step.ID)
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
				return fmt.Errorf("workflow %q step %q: type must be event, hold, command, or query", w.Name, step.ID)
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
