package ai

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/shell"
)

func TestToolRetryGuardBlocksThirdIdenticalFailure(t *testing.T) {
	guard := newToolRetryGuard(nil)
	input := map[string]any{"line": "run mines.createBorehole holeType=powder"}
	failure := toolOutput{OK: false, Output: "error: Borehole: a record with this hole number already exists."}

	guard.observe(toolPlatformShell, input, failure)
	if err := guard.blocked(toolPlatformShell, input); err != nil {
		t.Fatalf("first failure blocked retry: %v", err)
	}

	guard.observe(toolPlatformShell, input, failure)
	if err := guard.blocked(toolPlatformShell, input); err == nil {
		t.Fatal("third identical attempt was not blocked")
	}

	guard.observe(toolPlatformShell, input, toolOutput{OK: true})
	if err := guard.blocked(toolPlatformShell, input); err != nil {
		t.Fatalf("success did not reset failure guard: %v", err)
	}
}

func TestToolRetryGuardCountsRepeatedCommandsOnce(t *testing.T) {
	guard := newToolRetryGuard(nil)
	input := map[string]any{"commands": []any{
		`batch '[]'`, `batch '[]'`, `batch '[]'`, `batch '[]'`, `batch '[]'`,
	}}
	failure := toolOutput{OK: false, Output: "error: duplicate"}
	guard.observe(toolPlatformShell, input, failure)
	if err := guard.blocked(toolPlatformShell, input); err != nil {
		t.Fatalf("one failed multi-command batch blocked retry: %v", err)
	}
	guard.observe(toolPlatformShell, input, failure)
	if err := guard.blocked(toolPlatformShell, input); err == nil {
		t.Fatal("second identical multi-command failure was not blocked")
	}
}

func TestToolRetryGuardKeysDomainSubcommandsSeparately(t *testing.T) {
	guard := newToolRetryGuard(nil)
	showView := map[string]any{"line": "domain show-view mines MinesOverview"}
	failure := toolOutput{OK: false, Output: "error: domain has no views"}
	for i := 0; i < maxIdenticalToolFailures; i++ {
		guard.observe(toolPlatformShell, showView, failure)
	}
	if err := guard.blocked(toolPlatformShell, showView); err == nil {
		t.Fatal("repeated domain show-view failure was not blocked")
	}
	if err := guard.blocked(toolPlatformShell, map[string]any{"line": "domain show-model mines sample"}); err != nil {
		t.Fatalf("different domain subcommand was falsely blocked: %v", err)
	}
}

func TestToolRetryGuardIgnoresRetryBlockedMessages(t *testing.T) {
	guard := newToolRetryGuard(nil)
	input := map[string]any{"line": "run mines.createBorehole holeType=powder"}
	failure := toolOutput{OK: false, Output: "error: Borehole: a hole number already exists."}
	guard.observe(toolPlatformShell, input, failure)
	guard.observe(toolPlatformShell, input, failure)
	guard.observe(toolPlatformShell, input, toolOutput{
		OK:    false,
		Error: "platform_shell:run:mines.createBorehole failed 2 times with the same error. Automatic retry is blocked; do not call this operation again. Last error: first failure",
	})
	err := guard.blocked(toolPlatformShell, input)
	if err == nil {
		t.Fatal("expected retry block")
	}
	if strings.Count(err.Error(), "Automatic retry is blocked") != 1 || strings.Contains(err.Error(), "Last error: platform_shell") {
		t.Fatalf("blocked output nested into its own last-error message: %v", err)
	}
}

func TestHandleChatResumesMultiBatchApprovalWithoutFalseBlock(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Deleted the batch.",
		FinishReason: "stop",
	}}}
	var ran []string
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider:  provider,
		approvals: newApprovalStore(),
		runShell: func(_ context.Context, line string) shell.Result {
			ran = append(ran, line)
			return shell.Result{OK: true, Output: `{"ok":true}`, Data: map[string]any{"ok": true}}
		},
	}
	input := map[string]any{"commands": []any{
		`batch '[{"field":"mines.deleteSampleResult","args":{"id":"a"}}]'`,
		`batch '[{"field":"mines.deleteSampleResult","args":{"id":"b"}}]'`,
		`batch '[{"field":"mines.deleteSampleResult","args":{"id":"c"}}]'`,
		`batch '[{"field":"mines.deleteSampleResult","args":{"id":"d"}}]'`,
		`batch '[{"field":"mines.deleteSampleResult","args":{"id":"e"}}]'`,
	}}
	principal := &auth.Principal{UserID: "u1", OrgID: "o1"}
	srv.approvals.issue(principal, "appr_1", "call_1", toolPlatformShell, input)

	body := `{"messages":[
		{"role":"user","parts":[{"type":"text","text":"Delete the results"}]},
		{"role":"assistant","parts":[
			{"type":"tool-platform_shell","toolCallId":"call_1","state":"approval-responded",
			 "input":{"commands":[
				"batch '[{\"field\":\"mines.deleteSampleResult\",\"args\":{\"id\":\"a\"}}]'",
				"batch '[{\"field\":\"mines.deleteSampleResult\",\"args\":{\"id\":\"b\"}}]'",
				"batch '[{\"field\":\"mines.deleteSampleResult\",\"args\":{\"id\":\"c\"}}]'",
				"batch '[{\"field\":\"mines.deleteSampleResult\",\"args\":{\"id\":\"d\"}}]'",
				"batch '[{\"field\":\"mines.deleteSampleResult\",\"args\":{\"id\":\"e\"}}]'"
			 ]},
			 "approval":{"id":"appr_1","approved":true}}
		]}
	]}`
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(body))
	req = req.WithContext(auth.WithPrincipal(req.Context(), principal))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if len(ran) != 5 {
		t.Fatalf("approved multi-batch call ran %d commands, want 5: %v", len(ran), ran)
	}
	if strings.Contains(rec.Body.String(), "Automatic retry is blocked") {
		t.Fatalf("approved batch was falsely blocked: %s", rec.Body.String())
	}
}

func TestToolRetryGuardHistoryResetsAfterNewUserMessage(t *testing.T) {
	call := toolCall{ID: "call-1", Function: toolFunction{
		Name:      toolPlatformShell,
		Arguments: `{"line":"run mines.createBorehole"}`,
	}}
	history := []roleMessage{
		{Role: "user", Content: "Create the borehole"},
		{Role: "assistant", ToolCalls: []toolCall{call}},
		{Role: "tool", ToolCallID: "call-1", Content: `{"ok":false,"output":"duplicate"}`},
		{Role: "assistant", ToolCalls: []toolCall{call}},
		{Role: "tool", ToolCallID: "call-1", Content: `{"ok":false,"output":"duplicate"}`},
	}

	if err := newToolRetryGuard(history).blocked(toolPlatformShell, map[string]any{"line": "run mines.createBorehole"}); err == nil {
		t.Fatal("saved failures did not block retry")
	}

	history = append(history, roleMessage{Role: "user", Content: "The sequence is fixed; try again"})
	if err := newToolRetryGuard(history).blocked(toolPlatformShell, map[string]any{"line": "run mines.createBorehole"}); err != nil {
		t.Fatalf("new user instruction did not reset retry guard: %v", err)
	}
}

func TestHandleChatBlocksRepeatedFailureFromHistoryBeforeApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID: "call_3",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"line":"run mines.createBorehole holeType=core"}`,
				},
			}},
		},
		{Content: "Creation is blocked by the repeated sequence error.", FinishReason: "stop"},
	}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: false, Output: "duplicate"}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{
		"messages":[
			{"role":"user","parts":[{"type":"text","text":"Create the borehole"}]},
			{"role":"assistant","parts":[
				{"type":"tool-platform_shell","toolCallId":"call_1","state":"output-available",
				 "input":{"line":"run mines.createBorehole holeType=powder"},
				 "output":{"ok":false,"output":"error: Borehole: a record with this hole number already exists."}},
				{"type":"tool-platform_shell","toolCallId":"call_2","state":"output-available",
				 "input":{"line":"run mines.createBorehole holeType=powder latitude=1"},
				 "output":{"ok":false,"output":"error: Borehole: a record with this hole number already exists."}}
			]}
		]
	}`))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatalf("blocked command ran %d times", ran)
	}
	events := decodeSSE(t, rec.Body.String())
	if containsSubsequence(eventTypes(events), []string{"tool-approval-request"}) {
		t.Fatal("blocked command requested approval")
	}

	body := rec.Body.String()
	if !strings.Contains(body, "Automatic retry is blocked") {
		t.Fatalf("missing circuit-breaker output: %s", body)
	}
}

func TestHandleChatRejectsInvalidMutationArgumentsBeforeApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID: "call_1",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"line":"run mines.createBorehole projectId=1"}`,
				},
			}},
		},
		{Content: "The argument is not supported.", FinishReason: "stop"},
	}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		validateShell: func(context.Context, string) error {
			return errors.New(`unknown arg "projectId"`)
		},
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: true}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Create a borehole"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatal("invalid mutation executed")
	}
	events := decodeSSE(t, rec.Body.String())
	if containsSubsequence(eventTypes(events), []string{"tool-approval-request"}) {
		t.Fatal("invalid mutation requested approval")
	}
	if !strings.Contains(rec.Body.String(), "unknown arg") {
		t.Fatalf("missing validation result: %s", rec.Body.String())
	}
}
