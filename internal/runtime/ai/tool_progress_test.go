package ai

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/progress"
	"kaizengo/internal/runtime/shell"
)

func TestExecPlatformCommandsStreamsBatchProgress(t *testing.T) {
	fields := []string{"mines.deleteSampleResult", "mines.deleteSample", "mines.deleteBorehole"}
	srv := &Server{
		runShell: func(ctx context.Context, line string) shell.Result {
			if !strings.HasPrefix(line, "batch ") {
				t.Fatalf("unexpected line %q", line)
			}
			progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchStart, Total: len(fields)})
			for i, field := range fields {
				key := string(rune('a' + i))
				progress.Report(ctx, progress.Event{
					Phase: progress.PhaseBatchChange, Index: i + 1, Completed: i,
					Total: len(fields), Field: field, Key: key,
				})
				progress.Report(ctx, progress.Event{
					Phase: progress.PhaseBatchChangeDone, Index: i + 1, Completed: i + 1,
					Total: len(fields), Field: field, Key: key,
				})
			}
			progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchCommit, Completed: len(fields), Total: len(fields)})
			progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchDone, Completed: len(fields), Total: len(fields)})
			return shell.Result{OK: true, Output: "{}", Data: map[string]any{}}
		},
	}
	rec := httptest.NewRecorder()
	sse := newSSEWriter(rec)
	out, _ := srv.execToolWithTimeout(
		context.Background(), sse, "call_1", toolPlatformShell,
		map[string]any{"commands": []any{`batch '[{"field":"mines.deleteSampleResult"}]'`}},
		5*time.Second,
	)
	if !out.OK {
		t.Fatalf("tool output = %#v", out)
	}

	events := decodeSSE(t, rec.Body.String()+"data: [DONE]\n\n")
	var updates []map[string]any
	for _, event := range events {
		if event["type"] != "tool-output-available" {
			continue
		}
		if event["preliminary"] != true {
			t.Fatalf("progress output not preliminary: %#v", event)
		}
		output, _ := event["output"].(map[string]any)
		update, _ := output["progress"].(map[string]any)
		if update == nil {
			t.Fatalf("missing progress payload: %#v", event)
		}
		updates = append(updates, update)
	}
	if len(updates) < 2+2*len(fields)+2 {
		t.Fatalf("progress updates = %d, want at least %d: %#v", len(updates), 2+2*len(fields)+2, updates)
	}
	if updates[0]["kind"] != "command" || updates[0]["phase"] != "command_start" {
		t.Fatalf("first update = %#v, want command start", updates[0])
	}
	var sawStart, sawChange, sawDone bool
	for _, update := range updates {
		if update["kind"] != "batch" {
			continue
		}
		started, _ := update["startedAt"].(float64)
		deadline, _ := update["deadlineAt"].(float64)
		if started <= 0 || deadline <= started {
			t.Fatalf("progress timing missing: %#v", update)
		}
		switch update["phase"] {
		case progress.PhaseBatchStart:
			sawStart = update["total"] == float64(len(fields))
		case progress.PhaseBatchChange:
			if update["index"] == float64(2) && update["field"] == fields[1] && update["key"] == "b" {
				sawChange = true
			}
		case progress.PhaseBatchDone:
			sawDone = update["completed"] == float64(len(fields)) && update["total"] == float64(len(fields))
		}
	}
	if !sawStart || !sawChange || !sawDone {
		t.Fatalf("batch progress missing start/change/done: %#v", updates)
	}
}

func TestToolTimeoutReturnsFriendlyError(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID:   "call_1",
				Type: "function",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"commands":["query demo.slow"]}`,
				},
			}},
		},
		{Content: "Timed out.", FinishReason: "stop"},
	}}
	cancelled := make(chan struct{})
	srv := &Server{
		cfg: func() Config {
			return Config{
				BaseURL:     "http://example.test/v1",
				APIKey:      "k",
				Model:       "test-model",
				MaxSteps:    4,
				ToolTimeout: 40 * time.Millisecond,
			}
		},
		provider: provider,
		runShell: func(ctx context.Context, _ string) shell.Result {
			<-ctx.Done()
			close(cancelled)
			return shell.Result{OK: false, Output: "error: context deadline exceeded"}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Run a slow query"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	select {
	case <-cancelled:
	default:
		t.Fatal("shell command did not observe context cancellation")
	}
	events := decodeSSE(t, rec.Body.String())
	preliminary := 0
	var final map[string]any
	for _, event := range events {
		if event["type"] != "tool-output-available" {
			continue
		}
		output, _ := event["output"].(map[string]any)
		if event["preliminary"] == true {
			preliminary++
			if output == nil || output["progress"] == nil {
				t.Fatalf("preliminary event without progress: %#v", event)
			}
			continue
		}
		final = output
	}
	if preliminary == 0 {
		t.Fatal("expected at least one preliminary progress update")
	}
	if final == nil {
		t.Fatalf("missing final tool output in %#v", events)
	}
	if final["ok"] != false || final["timedOut"] != true {
		t.Fatalf("final output = %#v, want failed + timedOut", final)
	}
	errorText, _ := final["error"].(string)
	if !strings.Contains(errorText, "timed out after") || !strings.Contains(errorText, "Check current data") {
		t.Fatalf("timeout error = %q", errorText)
	}
}

func TestApprovedBatchResumeStreamsProgressBeforeFinal(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Done.",
		FinishReason: "stop",
	}}}
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", Model: "test-model", MaxSteps: 4}
		},
		provider:  provider,
		approvals: newApprovalStore(),
		runShell: func(ctx context.Context, _ string) shell.Result {
			progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchStart, Total: 1})
			progress.Report(ctx, progress.Event{
				Phase: progress.PhaseBatchChange, Index: 1, Completed: 0, Total: 1,
				Field: "mines.deleteBorehole",
			})
			progress.Report(ctx, progress.Event{Phase: progress.PhaseBatchDone, Completed: 1, Total: 1})
			return shell.Result{OK: true, Output: "{}", Data: map[string]any{}}
		},
	}
	srv.approvals.issue(&auth.Principal{UserID: "u1", OrgID: "o1"}, "appr_1", "call_1", toolPlatformShell, map[string]any{
		"commands": []any{`batch '[{"field":"mines.deleteBorehole"}]'`},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{
		"messageId":"a1",
		"messages":[
			{"id":"u1","role":"user","parts":[{"type":"text","text":"Delete borehole"}]},
			{"id":"a1","role":"assistant","parts":[
				{"type":"tool-platform_shell","toolCallId":"call_1","state":"approval-responded",
				 "input":{"commands":["batch '[{\"field\":\"mines.deleteBorehole\"}]'"]},
				 "approval":{"id":"appr_1","approved":true}}
			]}
		]
	}`))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	events := decodeSSE(t, rec.Body.String())
	preliminaryAt, finalAt := -1, -1
	for i, event := range events {
		if event["type"] != "tool-output-available" || event["toolCallId"] != "call_1" {
			continue
		}
		if event["preliminary"] == true {
			if preliminaryAt < 0 {
				preliminaryAt = i
			}
			continue
		}
		finalAt = i
	}
	if preliminaryAt < 0 || finalAt < 0 || preliminaryAt > finalAt {
		t.Fatalf("preliminary/final event order = %d/%d in %v", preliminaryAt, finalAt, eventTypes(events))
	}
}

func TestLoadConfigToolTimeout(t *testing.T) {
	clearConfigEnv(t)
	t.Setenv("KaizenGo_AI_TOOL_TIMEOUT_SECONDS", "45")
	cfg := LoadConfig()
	if cfg.ToolTimeout != 45*time.Second {
		t.Fatalf("ToolTimeout = %v, want 45s", cfg.ToolTimeout)
	}
	clearConfigEnv(t)
	if cfg := LoadConfig(); cfg.ToolTimeout != defaultToolTimeout {
		t.Fatalf("default ToolTimeout = %v, want %v", cfg.ToolTimeout, defaultToolTimeout)
	}
}
