package ai

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/runtime/progress"
)

const defaultToolTimeout = 120 * time.Second

// toolProgress is streamed in preliminary tool outputs so the UI can show
// elapsed time, a deadline countdown, and per-change batch progress.
type toolProgress struct {
	Kind              string `json:"kind,omitempty"`
	Phase             string `json:"phase,omitempty"`
	Line              string `json:"line,omitempty"`
	Command           int    `json:"command,omitempty"`
	CommandTotal      int    `json:"commandTotal,omitempty"`
	CompletedCommands int    `json:"completedCommands,omitempty"`
	Index             int    `json:"index,omitempty"`
	Completed         int    `json:"completed,omitempty"`
	Total             int    `json:"total,omitempty"`
	Field             string `json:"field,omitempty"`
	Key               string `json:"key,omitempty"`
	StartedAt         int64  `json:"startedAt,omitempty"`
	DeadlineAt        int64  `json:"deadlineAt,omitempty"`
}

type toolProgressKey struct{}

type toolProgressSession struct {
	sse       *sseWriter
	callID    string
	startedAt time.Time
	deadline  time.Time
	mu        sync.Mutex
	total     int
	finished  map[int]bool
	progress  toolProgress
}

func newToolProgressSession(sse *sseWriter, callID string, startedAt, deadline time.Time) *toolProgressSession {
	return &toolProgressSession{
		sse:       sse,
		callID:    callID,
		startedAt: startedAt,
		deadline:  deadline,
		finished:  map[int]bool{},
	}
}

func withToolProgressSession(ctx context.Context, session *toolProgressSession) context.Context {
	if session == nil {
		return ctx
	}
	return context.WithValue(ctx, toolProgressKey{}, session)
}

func toolProgressSessionFromContext(ctx context.Context) *toolProgressSession {
	if ctx == nil {
		return nil
	}
	session, _ := ctx.Value(toolProgressKey{}).(*toolProgressSession)
	return session
}

func (p *toolProgressSession) setCommandTotal(total int) {
	if p == nil {
		return
	}
	p.mu.Lock()
	p.total = total
	p.mu.Unlock()
}

func (p *toolProgressSession) commandStarted(index int, line string) {
	if p == nil {
		return
	}
	p.mu.Lock()
	p.progress = toolProgress{
		Kind:              "command",
		Phase:             "command_start",
		Line:              line,
		Command:           index,
		CommandTotal:      p.total,
		CompletedCommands: len(p.finished),
		StartedAt:         p.startedAt.UnixMilli(),
		DeadlineAt:        p.deadline.UnixMilli(),
	}
	p.emitLocked()
	p.mu.Unlock()
}

func (p *toolProgressSession) commandFinished(index int) {
	if p == nil {
		return
	}
	p.mu.Lock()
	if p.finished == nil {
		p.finished = map[int]bool{}
	}
	p.finished[index] = true
	p.mu.Unlock()
}

func (p *toolProgressSession) batchEvent(commandIndex int, line string, event progress.Event) {
	if p == nil {
		return
	}
	p.mu.Lock()
	p.progress = toolProgress{
		Kind:              "batch",
		Phase:             event.Phase,
		Line:              line,
		Command:           commandIndex,
		CommandTotal:      p.total,
		CompletedCommands: len(p.finished),
		Index:             event.Index,
		Completed:         event.Completed,
		Total:             event.Total,
		Field:             event.Field,
		Key:               event.Key,
		StartedAt:         p.startedAt.UnixMilli(),
		DeadlineAt:        p.deadline.UnixMilli(),
	}
	p.emitLocked()
	p.mu.Unlock()
}

func (p *toolProgressSession) emitLocked() {
	if p.sse == nil || p.callID == "" {
		return
	}
	update := p.progress
	p.sse.send(map[string]any{
		"type":        "tool-output-available",
		"toolCallId":  p.callID,
		"output":      toolOutput{OK: true, Progress: &update},
		"preliminary": true,
	})
}

// execToolWithTimeout runs one tool call with a deadline and attaches a
// progress session so platform_shell can stream preliminary updates.
func (s *Server) execToolWithTimeout(
	ctx context.Context,
	sse *sseWriter,
	callID string,
	name string,
	input map[string]any,
	timeout time.Duration,
) (toolOutput, time.Duration) {
	if timeout <= 0 {
		timeout = defaultToolTimeout
	}
	started := time.Now()
	deadline := started.Add(timeout)
	toolCtx, cancel := context.WithDeadline(ctx, deadline)
	defer cancel()
	if sse != nil && callID != "" {
		toolCtx = withToolProgressSession(toolCtx, newToolProgressSession(sse, callID, started, deadline))
	}
	output := s.execTool(toolCtx, name, input)
	if errors.Is(toolCtx.Err(), context.DeadlineExceeded) {
		output = toolTimedOutOutput(output, timeout)
	}
	return output, time.Since(started)
}

func toolTimedOutOutput(output toolOutput, timeout time.Duration) toolOutput {
	message := fmt.Sprintf(
		"Tool timed out after %s and was cancelled. Check current data before retrying.",
		formatToolTimeout(timeout),
	)
	if len(output.Results) > 0 {
		output.OK = false
		output.TimedOut = true
		output.Error = message
		if strings.TrimSpace(output.Output) == "" {
			output.Output = message
		}
		for i := range output.Results {
			result := &output.Results[i]
			if result.OK {
				continue
			}
			combined := strings.ToLower(result.Error + " " + result.Output)
			if strings.TrimSpace(combined) == "" ||
				strings.Contains(combined, "context deadline") ||
				strings.Contains(combined, "timeout") ||
				strings.Contains(combined, "timed out") {
				result.Output = message
				result.Error = message
			}
		}
		return output
	}
	output.OK = false
	output.TimedOut = true
	output.Output = message
	output.Error = message
	return output
}

func formatToolTimeout(timeout time.Duration) string {
	seconds := int(timeout.Round(time.Second) / time.Second)
	if seconds <= 0 {
		seconds = 1
	}
	if seconds%60 == 0 {
		return fmt.Sprintf("%dm", seconds/60)
	}
	if seconds > 60 {
		return fmt.Sprintf("%dm %ds", seconds/60, seconds%60)
	}
	return fmt.Sprintf("%ds", seconds)
}
