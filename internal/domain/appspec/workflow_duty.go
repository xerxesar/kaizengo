package appspec

import (
	"fmt"
	"strings"
)

// DutyKinds are the built-in categories a reusable duty can represent.
// Approval behavior (approve/reject decisions and lifecycle gating) applies to every kind.
var DutyKinds = []string{"approval", "quality_control", "review", "query", "contact", "report"}

// DutyEscalationSpec configures when a duty escalates while it waits.
// Durations are minutes. AfterMinutes <= 0 disables escalation for the step.
// RepeatMinutes <= 0 repeats at AfterMinutes. Max <= 0 means unlimited escalations.
type DutyEscalationSpec struct {
	AfterMinutes  int    `yaml:"afterMinutes,omitempty"`
	RepeatMinutes int    `yaml:"repeatMinutes,omitempty"`
	Max           int    `yaml:"max,omitempty"`
	To            string `yaml:"to,omitempty"`
	Level         string `yaml:"level,omitempty"`
}

// DutyActionSpec is a side effect fired by a duty lifecycle event.
// Action is notify (inbox notification and optional mail) or workflow (start another workflow).
type DutyActionSpec struct {
	Action   string         `yaml:"action"`
	To       string         `yaml:"to,omitempty"`
	Message  string         `yaml:"message,omitempty"`
	Level    string         `yaml:"level,omitempty"`
	SendMail bool           `yaml:"sendMail,omitempty"`
	Workflow string         `yaml:"workflow,omitempty"`
	Args     map[string]any `yaml:"args,omitempty"`
}

// DutyTriggerEvents are the duty lifecycle events actions can listen to.
var DutyTriggerEvents = []string{"request", "escalate", "approve", "reject"}

// IsDutyKind reports whether kind is a supported duty category. Empty defaults to approval.
func IsDutyKind(kind string) bool {
	kind = strings.ToLower(strings.TrimSpace(kind))
	if kind == "" {
		return true
	}
	for _, allowed := range DutyKinds {
		if kind == allowed {
			return true
		}
	}
	return false
}

// validateDutyStep validates either a named duty reference or an inline duty config.
func validateDutyStep(workflow string, step WorkflowStepSpec) error {
	ref := strings.TrimSpace(step.Duty)
	name := strings.TrimSpace(step.Name)
	if ref == "" && name == "" {
		return fmt.Errorf("workflow %q step %q: duty or name is required", workflow, step.ID)
	}
	if ref != "" && name != "" {
		return fmt.Errorf("workflow %q step %q: use duty reference or inline name, not both", workflow, step.ID)
	}
	if ref != "" && (step.Escalation != nil || len(step.OnRequest) > 0 || len(step.OnEscalate) > 0 || len(step.OnApprove) > 0 || len(step.OnReject) > 0 || strings.TrimSpace(step.DutyKind) != "") {
		return fmt.Errorf("workflow %q step %q: dutyKind, escalation, and triggers live on the referenced duty", workflow, step.ID)
	}
	if name != "" {
		if !IsDutyKind(step.DutyKind) {
			return fmt.Errorf("workflow %q step %q: dutyKind must be one of %s", workflow, step.ID, strings.Join(DutyKinds, ", "))
		}
		if err := validateDutyEscalation(step.Escalation); err != nil {
			return fmt.Errorf("workflow %q step %q: %w", workflow, step.ID, err)
		}
		groups := []struct {
			event  string
			action []DutyActionSpec
		}{
			{"request", step.OnRequest},
			{"escalate", step.OnEscalate},
			{"approve", step.OnApprove},
			{"reject", step.OnReject},
		}
		for _, g := range groups {
			if err := validateDutyActions(g.event, g.action); err != nil {
				return fmt.Errorf("workflow %q step %q: %w", workflow, step.ID, err)
			}
		}
	}
	return nil
}

func validateDutyEscalation(e *DutyEscalationSpec) error {
	if e == nil {
		return nil
	}
	if e.AfterMinutes < 0 || e.RepeatMinutes < 0 || e.Max < 0 {
		return fmt.Errorf("escalation minutes and max must be zero or positive")
	}
	if e.AfterMinutes == 0 && (e.RepeatMinutes > 0 || e.Max > 0 || strings.TrimSpace(e.To) != "" || strings.TrimSpace(e.Level) != "") {
		return fmt.Errorf("escalation afterMinutes must be positive when escalation parameters are set")
	}
	if err := validateNoteLevel(e.Level); err != nil {
		return fmt.Errorf("escalation: %w", err)
	}
	return nil
}

func validateDutyActions(event string, actions []DutyActionSpec) error {
	for i, a := range actions {
		loc := fmt.Sprintf("%s[%d]", event, i)
		action := strings.ToLower(strings.TrimSpace(a.Action))
		if action == "" {
			action = "notify"
		}
		switch action {
		case "notify":
			if strings.TrimSpace(a.To) == "" {
				return fmt.Errorf("%s: to is required for notify", loc)
			}
			if err := validateNoteLevel(a.Level); err != nil {
				return fmt.Errorf("%s: %w", loc, err)
			}
		case "workflow":
			if err := validateOpRef(a.Workflow); err != nil {
				return fmt.Errorf("%s: workflow: %w", loc, err)
			}
			if !strings.Contains(strings.TrimSpace(a.Workflow), ".") {
				return fmt.Errorf("%s: workflow must be app.workflow", loc)
			}
		default:
			return fmt.Errorf("%s: action must be notify or workflow", loc)
		}
	}
	return nil
}
