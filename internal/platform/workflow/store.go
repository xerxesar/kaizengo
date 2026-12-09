package workflow

import (
	"context"
	"strings"
	"time"

	"kaizengo/internal/domain/appspec"
)

const (
	RunRunning   = "running"
	RunWaiting   = "waiting"
	RunFailed    = "failed"
	RunSucceeded = "succeeded"
	RunDismissed = "dismissed"

	StepPending   = "pending"
	StepLeased    = "leased"
	StepWaiting   = "waiting"
	StepSucceeded = "succeeded"
	StepFailed    = "failed"
	StepSkipped   = "skipped"

	NoteNotify  = "notify"
	NoteFailure = "failure"

	NoteStatusCritical = "critical"
	NoteStatusWarning  = "warning"
	NoteStatusNormal   = "normal"
	NoteStatusInfo     = "info"
)

// NoteStatusFor returns the inbox severity for a notification.
// An empty level uses critical for failures and normal otherwise.
func NoteStatusFor(kind, level string) string {
	level = strings.ToLower(strings.TrimSpace(level))
	switch level {
	case NoteStatusCritical, NoteStatusWarning, NoteStatusNormal, NoteStatusInfo:
		return level
	}
	if strings.EqualFold(strings.TrimSpace(kind), NoteFailure) {
		return NoteStatusCritical
	}
	return NoteStatusNormal
}

// Run is one execution of a workflow definition, snapshotted at start.
type Run struct {
	ID, OrgID, UserID string
	App, Workflow     string
	Status, Error     string
	Input             map[string]any
	Context           map[string]any
	Definition        appspec.WorkflowSpec
	DefinitionRevision int64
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

// Notification is one person's notice about a run.
// UserID is empty when the audience could not be resolved to a person.
type Notification struct {
	ID, OrgID, UserID, RunID, StepKey, Kind, Status, Audience, Message string
	Links                                                                []RecordLink
	Read                                                                 bool
	CreatedAt                                                            time.Time
}

// Mail is a message in one person's mailbox.
type Mail struct {
	ID, OrgID, UserID, RunID, Subject, Body string
	Read                                    bool
	CreatedAt                               time.Time
}

// Store is the durable run log. Memory and Postgres both implement it.
type Store interface {
	CreateRun(ctx context.Context, run Run, steps []Step) error
	Claim(ctx context.Context, worker string) (*Step, error)
	GetRun(ctx context.Context, id string) (Run, []Step, error)
	ListRuns(ctx context.Context, orgID string) ([]Run, error)
	ListNotifications(ctx context.Context, orgID string) ([]Notification, error)
	// ListForUser returns that person's notifications, newest first.
	ListForUser(ctx context.Context, orgID, userID string) ([]Notification, error)
	ListMail(ctx context.Context, orgID, userID string) ([]Mail, error)
	// FinishStep records a terminal step status and the run status that follows.
	FinishStep(ctx context.Context, runID, stepID, stepStatus, runStatus, errText string, output map[string]any) error
	// MergeRunInput overlays keys onto a run's input (command resume).
	MergeRunInput(ctx context.Context, runID string, overlay map[string]any) error
	// MergeRunContext shallow-merges records into a run's context (step outputs).
	MergeRunContext(ctx context.Context, runID string, overlay map[string]any) error
	Notify(ctx context.Context, n Notification) error
	SaveMail(ctx context.Context, m Mail) error
	MarkRead(ctx context.Context, orgID, userID, kind, id string) error
	// MarkAllRead marks every unread notification or mail row read for that user.
	MarkAllRead(ctx context.Context, orgID, userID, kind string) error
	// UpdateStepOutput replaces one step's output without changing status.
	UpdateStepOutput(ctx context.Context, runID, stepID string, output map[string]any) error
	// CancelActiveSteps skips pending, leased, and waiting steps and sets the run status.
	CancelActiveSteps(ctx context.Context, runID, runStatus, errText string) error
	// MarkRunInboxRead marks every notification and mail row for one run read in the org.
	MarkRunInboxRead(ctx context.Context, orgID, runID string) error
}
