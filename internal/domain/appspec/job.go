package appspec

import (
	"fmt"
	"strings"
)

const (
	JobCommand  = "command"
	JobQuery    = "query"
	JobWorkflow = "workflow"
	JobNotify   = "notify"
)

// JobSpec is a background or scheduled unit of work owned by one app.
// Schedule is a 5-field cron in UTC. Omit it for a background job that runs
// only when something enqueues it.
// Exactly one of command, query, workflow, or notify (to + message).
type JobSpec struct {
	Name     string `yaml:"name"`
	Schedule string `yaml:"schedule,omitempty"`
	As       string `yaml:"as,omitempty"`
	Command  string `yaml:"command,omitempty"`
	Query    string `yaml:"query,omitempty"`
	Workflow string `yaml:"workflow,omitempty"`
	To       string `yaml:"to,omitempty"`
	Message  string `yaml:"message,omitempty"`
	Level    string `yaml:"level,omitempty"`
	// SendMail also writes a mail row (default false for jobs; workflow notify steps still mail).
	SendMail bool `yaml:"sendMail,omitempty"`
}

// Kind is command, query, workflow, or notify.
func (j JobSpec) Kind() string {
	switch {
	case strings.TrimSpace(j.Command) != "":
		return JobCommand
	case strings.TrimSpace(j.Query) != "":
		return JobQuery
	case strings.TrimSpace(j.Workflow) != "":
		return JobWorkflow
	case strings.TrimSpace(j.To) != "" || strings.TrimSpace(j.Message) != "":
		return JobNotify
	default:
		return ""
	}
}

// ActionRef is the dotted command, query, or workflow this job runs.
func (j JobSpec) ActionRef(owner string) string {
	switch j.Kind() {
	case JobCommand:
		return qualifyRef(owner, j.Command)
	case JobQuery:
		return qualifyRef(owner, j.Query)
	case JobWorkflow:
		return qualifyRef(owner, j.Workflow)
	default:
		return ""
	}
}

func validateJobs(s AppSpec) error {
	seen := map[string]struct{}{}
	for _, j := range s.Jobs {
		if !fieldNameRe.MatchString(j.Name) {
			return fmt.Errorf("job %q: invalid name", j.Name)
		}
		if _, ok := seen[j.Name]; ok {
			return fmt.Errorf("duplicate job %q", j.Name)
		}
		seen[j.Name] = struct{}{}
		if err := validateJobAction(j.Name, j, true); err != nil {
			return err
		}
	}
	return nil
}

// validateJobAction checks a job body. requireAs is set for definitions that
// call a command, query, or workflow with no signed-in caller.
func validateJobAction(name string, j JobSpec, requireAs bool) error {
	n := 0
	if strings.TrimSpace(j.Command) != "" {
		n++
	}
	if strings.TrimSpace(j.Query) != "" {
		n++
	}
	if strings.TrimSpace(j.Workflow) != "" {
		n++
	}
	if strings.TrimSpace(j.To) != "" || strings.TrimSpace(j.Message) != "" {
		n++
	}
	if n != 1 {
		return fmt.Errorf("job %q: set one of command, query, workflow, or to/message", name)
	}
	if sched := strings.TrimSpace(j.Schedule); sched != "" {
		if err := ValidateSchedule(sched); err != nil {
			return fmt.Errorf("job %q: %w", name, err)
		}
	}
	switch j.Kind() {
	case JobCommand:
		if err := validateOpRef(j.Command); err != nil {
			return fmt.Errorf("job %q: command: %w", name, err)
		}
	case JobQuery:
		if err := validateOpRef(j.Query); err != nil {
			return fmt.Errorf("job %q: query: %w", name, err)
		}
	case JobWorkflow:
		if err := validateOpRef(j.Workflow); err != nil {
			return fmt.Errorf("job %q: workflow: %w", name, err)
		}
	case JobNotify:
		if strings.TrimSpace(j.To) == "" {
			return fmt.Errorf("job %q: to is required", name)
		}
		if strings.TrimSpace(j.Message) == "" {
			return fmt.Errorf("job %q: message is required", name)
		}
		if err := validateAudience(j.To, true); err != nil {
			return fmt.Errorf("job %q: to: %w", name, err)
		}
		if err := validateNoteLevel(j.Level); err != nil {
			return fmt.Errorf("job %q: %w", name, err)
		}
	}
	if requireAs && j.Kind() != JobNotify {
		if err := validateAudience(j.As, false); err != nil {
			return fmt.Errorf("job %q: as: %w", name, err)
		}
	} else if strings.TrimSpace(j.As) != "" {
		if err := validateAudience(j.As, false); err != nil {
			return fmt.Errorf("job %q: as: %w", name, err)
		}
	}
	return nil
}

func validateNoteLevel(level string) error {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "", "critical", "warning", "normal", "info":
		return nil
	default:
		return fmt.Errorf("invalid notification level %q (critical, warning, normal, info)", level)
	}
}

func validateAudience(ref string, allowPath bool) error {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return fmt.Errorf("user:<id> or role:<name> is required")
	}
	if allowPath && strings.HasPrefix(ref, "$.") {
		return nil
	}
	kind, rest, ok := strings.Cut(ref, ":")
	if !ok || (kind != "user" && kind != "role") || strings.TrimSpace(rest) == "" {
		return fmt.Errorf("must be user:<id> or role:<name>")
	}
	return nil
}
