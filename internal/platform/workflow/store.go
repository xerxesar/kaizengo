package workflow

import (
	"context"
	"time"

	"kaizengo/packages/sdk-go/appspec"
)

const (
	RunRunning   = "running"
	RunWaiting   = "waiting"
	RunFailed    = "failed"
	RunSucceeded = "succeeded"

	StepPending   = "pending"
	StepLeased    = "leased"
	StepWaiting   = "waiting"
	StepSucceeded = "succeeded"
	StepFailed    = "failed"

	NoteNotify  = "notify"
	NoteFailure = "failure"
)

// Run is one execution of a workflow definition, snapshotted at start.
type Run struct {
	ID, OrgID, UserID string
	App, Workflow     string
	Status, Error     string
	Input             map[string]any
	Definition        appspec.WorkflowSpec
	CreatedAt         time.Time
}

// Step is one ackable unit inside a run.
type Step struct {
	ID, RunID, Key, Type string
	Position             int
	Status, Error        string
	Spec                 appspec.WorkflowStepSpec
	Output               map[string]any
}

// Notification is what a person or role is told about a run.
type Notification struct {
	ID, OrgID, RunID, StepKey, Kind, Audience, Message string
	CreatedAt                                          time.Time
}

// Store is the durable run log. Memory and Postgres both implement it.
type Store interface {
	CreateRun(ctx context.Context, run Run, steps []Step) error
	Claim(ctx context.Context, worker string) (*Step, error)
	GetRun(ctx context.Context, id string) (Run, []Step, error)
	ListRuns(ctx context.Context, orgID string) ([]Run, error)
	ListNotifications(ctx context.Context, orgID string) ([]Notification, error)
	// FinishStep records a terminal step status and the run status that follows.
	FinishStep(ctx context.Context, runID, stepID, stepStatus, runStatus, errText string, output map[string]any) error
	Notify(ctx context.Context, n Notification) error
}
