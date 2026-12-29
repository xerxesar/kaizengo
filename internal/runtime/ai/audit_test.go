package ai

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/shell"
)

func newAuditTestServer(buf *bytes.Buffer, provider *scriptedProvider, runShell shellRunner) *Server {
	return &Server{
		host: &module.Host{Log: slog.New(slog.NewJSONHandler(buf, nil))},
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider:     provider,
		runShell:     runShell,
		buildContext: func(context.Context, *pageContext) string { return "" },
	}
}

func TestHandleChatAuditsToolExecution(t *testing.T) {
	var buf bytes.Buffer
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID:   "call_1",
				Type: "function",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"commands":["query demo.a"]}`,
				},
			}},
		},
		{Content: "Done.", FinishReason: "stop"},
	}}
	srv := newAuditTestServer(&buf, provider, func(context.Context, string) shell.Result {
		return shell.Result{OK: true, Output: "ok"}
	})

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"id":"chat-1","messages":[{"role":"user","parts":[{"type":"text","text":"list"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	srv.handleChat(httptest.NewRecorder(), req)

	logged := buf.String()
	for _, want := range []string{`"event":"ai.tool"`, `"decision":"auto"`, `"userId":"u1"`, `"sessionId":"ses_chat-1"`, `"tool":"platform_shell"`} {
		if !strings.Contains(logged, want) {
			t.Fatalf("audit log missing %s: %s", want, logged)
		}
	}
}

func TestHandleChatAuditsApprovalRequest(t *testing.T) {
	var buf bytes.Buffer
	provider := &scriptedProvider{turns: []assistantTurn{{
		FinishReason: "tool_calls",
		ToolCalls: []toolCall{{
			ID:   "call_1",
			Type: "function",
			Function: toolFunction{
				Name:      toolPlatformShell,
				Arguments: `{"commands":["run demo.update id=1"]}`,
			},
		}},
	}}}
	srv := newAuditTestServer(&buf, provider, func(context.Context, string) shell.Result {
		t.Fatal("mutating command ran without approval")
		return shell.Result{}
	})

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"id":"chat-1","messages":[{"role":"user","parts":[{"type":"text","text":"update"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	srv.handleChat(httptest.NewRecorder(), req)

	logged := buf.String()
	for _, want := range []string{`"event":"ai.approval"`, `"decision":"requested"`, `"tool":"platform_shell"`} {
		if !strings.Contains(logged, want) {
			t.Fatalf("audit log missing %s: %s", want, logged)
		}
	}
}
