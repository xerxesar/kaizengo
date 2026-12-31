// Package progress carries execution progress callbacks in a context so
// long-running operations (for example atomic batch saves) can report
// per-step updates to callers without importing each other.
package progress

import "context"

const (
	PhaseBatchStart      = "batch_start"
	PhaseBatchChange     = "batch_change"
	PhaseBatchChangeDone = "batch_change_done"
	PhaseBatchCommit     = "batch_commit"
	PhaseBatchDone       = "batch_done"
	PhaseBatchFailed     = "batch_failed"
)

// Event describes one progress update. Index/Total/Completed are used for
// batch changes; Field is the command field being applied and Key its optional
// batch key.
type Event struct {
	Phase     string
	Index     int
	Completed int
	Total     int
	Field     string
	Key       string
	Error     string
}

// Reporter receives progress events synchronously.
type Reporter func(Event)

type reporterKey struct{}

// WithReporter attaches a progress reporter to ctx. A nil reporter leaves ctx
// unchanged.
func WithReporter(ctx context.Context, reporter Reporter) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	if reporter == nil {
		return ctx
	}
	return context.WithValue(ctx, reporterKey{}, reporter)
}

// Report sends an event to the reporter attached to ctx, if any.
func Report(ctx context.Context, event Event) {
	if ctx == nil {
		return
	}
	reporter, _ := ctx.Value(reporterKey{}).(Reporter)
	if reporter != nil {
		reporter(event)
	}
}
