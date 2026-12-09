package job

import (
	"context"
	"time"
)

const (
	RunRunning   = "running"
	RunSucceeded = "succeeded"
	RunFailed    = "failed"
	RunDismissed = "dismissed"

	// MissedMessage is stored when a schedule time passed while the process was down.
	MissedMessage = "job failed to start on time, you can run it manually now"

	// Grace is how late a due time may be and still run.
	// A 1s tick and a short restart stay inside it. Anything older was not up.
	Grace = time.Minute

	// MissedCap bounds how many missed occurrences one tick records.
	MissedCap = 48
)

// Run is one occurrence of a job.
type Run struct {
	ID, OrgID, UserID string
	App, Job          string
	Status, Error     string
	ScheduledFor      time.Time
	Manual            bool
	WorkflowRunID     string
	StepKey           string
	StartedAt         time.Time
	FinishedAt        time.Time
	CreatedAt         time.Time
}

// Action is the work a scheduled row or an enqueue performs.
// Kind is command, query, workflow, or notify.
type Action struct {
	Kind     string         `json:"kind"`
	Ref      string         `json:"ref,omitempty"`
	To       string         `json:"to,omitempty"`
	Message  string         `json:"message,omitempty"`
	Level    string         `json:"level,omitempty"`
	SendMail bool           `json:"sendMail,omitempty"`
	As       string         `json:"as,omitempty"`
	Args     map[string]any `json:"args,omitempty"`
	Schedule string         `json:"schedule,omitempty"`
	Persist  bool           `json:"persist,omitempty"`
	Once     bool           `json:"once,omitempty"`
	App      string         `json:"app,omitempty"`
	Name     string         `json:"name,omitempty"`
	FromStep bool           `json:"fromStep,omitempty"`
}

// Schedule is the next due time for one job in one organization,
// or for one workflow step.
type Schedule struct {
	App, Job, OrgID string
	WorkflowRunID   string
	StepKey         string
	NextRunAt       time.Time
	Once            bool
	Persist         bool
	Action          *Action
}

// Store is the durable job log. Memory and Postgres both implement it.
type Store interface {
	UpsertSchedule(ctx context.Context, s Schedule) error
	GetSchedule(ctx context.Context, app, name, orgID, workflowRunID, stepKey string) (Schedule, bool, error)
	ListStepSchedules(ctx context.Context) ([]Schedule, error)
	DeleteSchedule(ctx context.Context, app, name, orgID, workflowRunID, stepKey string) error
	DeleteStep(ctx context.Context, workflowRunID, stepKey string) error
	DeleteWorkflowRun(ctx context.Context, workflowRunID string) error
	DismissWorkflowRuns(ctx context.Context, workflowRunID, errText string) error
	CreateRun(ctx context.Context, run Run) error
	FinishRun(ctx context.Context, id, status, errText string) error
	GetRun(ctx context.Context, id string) (Run, error)
	ListRuns(ctx context.Context, orgID string) ([]Run, error)
}
