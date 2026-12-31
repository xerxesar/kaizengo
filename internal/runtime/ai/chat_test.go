package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/shell"
)

type scriptedProvider struct {
	turns []assistantTurn
	calls [][]roleMessage
	tools [][]toolDef
}

func (p *scriptedProvider) Stream(
	_ context.Context,
	_ Config,
	messages []roleMessage,
	tools []toolDef,
	cb streamCallbacks,
) (assistantTurn, error) {
	cp := append([]roleMessage(nil), messages...)
	p.calls = append(p.calls, cp)
	p.tools = append(p.tools, tools)
	idx := len(p.calls) - 1
	if idx >= len(p.turns) {
		idx = len(p.turns) - 1
	}
	turn := p.turns[idx]
	if cb.OnText != nil && turn.Content != "" {
		cb.OnText(turn.Content)
	}
	return turn, nil
}

func decodeSSE(t *testing.T, body string) []map[string]any {
	t.Helper()
	var events []map[string]any
	done := false
	for _, frame := range strings.Split(body, "\n\n") {
		frame = strings.TrimSpace(frame)
		if frame == "" {
			continue
		}
		if !strings.HasPrefix(frame, "data: ") {
			t.Fatalf("unexpected SSE frame %q", frame)
		}
		payload := strings.TrimPrefix(frame, "data: ")
		if payload == "[DONE]" {
			done = true
			continue
		}
		var event map[string]any
		if err := json.Unmarshal([]byte(payload), &event); err != nil {
			t.Fatalf("invalid SSE JSON %q: %v", payload, err)
		}
		events = append(events, event)
	}
	if !done {
		t.Fatal("missing [DONE] terminator")
	}
	return events
}

func eventTypes(events []map[string]any) []string {
	out := make([]string, len(events))
	for i, e := range events {
		out[i], _ = e["type"].(string)
	}
	return out
}

func containsSubsequence(got, want []string) bool {
	if len(want) == 0 {
		return true
	}
	w := 0
	for _, g := range got {
		if g == want[w] {
			w++
			if w == len(want) {
				return true
			}
		}
	}
	return false
}

func TestHandleChatRunsPlatformShellToolAndStreamsProtocol(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID:   "call_1",
				Type: "function",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"line":"query demo.items"}`,
				},
			}},
		},
		{Content: "There are two items.", FinishReason: "stop"},
	}}
	var ranLine string
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(ctx context.Context, line string) shell.Result {
			ranLine = line
			if _, ok := auth.PrincipalFrom(ctx); !ok {
				t.Fatal("shell runner lost principal")
			}
			placement, ok := auth.PlacementFrom(ctx)
			if !ok || placement.CompanyID != "co-1" {
				t.Fatalf("shell runner lost placement: %+v ok=%v", placement, ok)
			}
			return shell.Result{OK: true, Output: "items\na\nb", Data: []any{"a", "b"}}
		},
	}

	reqBody := map[string]any{
		"messages": []map[string]any{{
			"id":    "m1",
			"role":  "user",
			"parts": []map[string]any{{"type": "text", "text": "Show me the items"}},
		}},
		"pageContext": map[string]any{
			"path":      "/app/demo/items",
			"app":       "demo",
			"appTitle":  "Demo",
			"menuLabel": "Items",
			"model":     "item",
			"placement": map[string]any{
				"companyId":   "co-1",
				"companyName": "Acme",
			},
		},
	}
	b, _ := json.Marshal(reqBody)
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(string(b)))
	req.Header.Set("X-Kaizengo-Company-Id", "co-1")
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{
		UserID: "u1", OrgID: "o1", Email: "a@example.com", Name: "Ada",
	}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get(uiMessageStreamHeader); got != "v1" {
		t.Fatalf("stream header = %q", got)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("content-type = %q", ct)
	}
	if ranLine != "query demo.items" {
		t.Fatalf("shell line = %q", ranLine)
	}

	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	want := []string{
		"start", "start-step",
		"tool-input-start", "tool-input-delta", "tool-input-available", "tool-output-available",
		"finish-step", "start-step",
		"text-start", "text-delta", "text-end",
		"finish-step", "finish",
	}
	if !containsSubsequence(types, want) {
		t.Fatalf("event sequence = %v, want subsequence %v", types, want)
	}
	for _, e := range events {
		if e["type"] == "finish" {
			if e["finishReason"] != "stop" {
				t.Fatalf("finishReason = %v", e["finishReason"])
			}
		}
		if e["type"] == "tool-output-available" && e["preliminary"] != true {
			out, _ := e["output"].(map[string]any)
			if out["ok"] != true || out["output"] != "items\na\nb" || out["changed"] != nil {
				t.Fatalf("tool output = %#v", e["output"])
			}
		}
	}

	if len(provider.calls) != 2 {
		t.Fatalf("provider calls = %d, want 2", len(provider.calls))
	}
	toolNames := map[string]bool{}
	for _, tool := range provider.tools[0] {
		toolNames[tool.Function.Name] = true
	}
	for _, want := range []string{toolPlatformShell, toolPlatformSearch, toolKnowledgeSearch, toolSkillLoad, toolMemorySave} {
		if !toolNames[want] {
			t.Fatalf("missing tool %q in %#v", want, provider.tools[0])
		}
	}
	first := provider.calls[0]
	if len(first) < 2 || first[0].Role != "system" || first[1].Role != "user" {
		t.Fatalf("first request messages = %#v", first)
	}
	system, _ := first[0].Content.(string)
	for _, want := range []string{"KaizenGo Assistant", "Path: /app/demo/items", "Menu: Items", "company=Acme", "Ada <a@example.com>"} {
		if !strings.Contains(system, want) {
			t.Fatalf("system prompt missing %q:\n%s", want, system)
		}
	}

	second := provider.calls[1]
	var foundAssistant, foundTool bool
	for _, m := range second {
		if m.Role == "assistant" && len(m.ToolCalls) == 1 && m.ToolCalls[0].ID == "call_1" {
			foundAssistant = true
		}
		if m.Role == "tool" && m.ToolCallID == "call_1" && strings.Contains(m.Content.(string), `"ok":true`) {
			foundTool = true
		}
	}
	if !foundAssistant || !foundTool {
		t.Fatalf("second request missing tool round-trip: %#v", second)
	}
}

func TestHandleChatReportsProviderErrorAsStreamPart(t *testing.T) {
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "m", MaxSteps: 2}
		},
		provider: &scriptedProvider{turns: []assistantTurn{{}}},
		runShell: func(context.Context, string) shell.Result { return shell.Result{} },
	}
	// Force an error through a provider that fails.
	srv.provider = errorProvider{err: "boom"}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"hi"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{Email: "a@b"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	events := decodeSSE(t, rec.Body.String())
	var sawError, sawFinishError bool
	for _, e := range events {
		if e["type"] == "error" && e["errorText"] == "boom" {
			sawError = true
		}
		if e["type"] == "finish" && e["finishReason"] == "error" {
			sawFinishError = true
		}
	}
	if !sawError || !sawFinishError {
		t.Fatalf("events = %v", events)
	}
}

type errorProvider struct{ err string }

func (p errorProvider) Stream(context.Context, Config, []roleMessage, []toolDef, streamCallbacks) (assistantTurn, error) {
	return assistantTurn{}, &testError{msg: p.err}
}

type testError struct{ msg string }

func (e *testError) Error() string { return e.msg }

func TestHandleChatRejectsUnconfigured(t *testing.T) {
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: defaultOpenAIBaseURL, Model: defaultOpenAIModel}
		},
		provider: &scriptedProvider{},
		runShell: func(context.Context, string) shell.Result { return shell.Result{} },
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{}`))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status = %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "KaizenGo_AI_API_KEY") {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestConvertUIMessagesRestoresToolHistory(t *testing.T) {
	msgs, err := convertUIMessages([]uiMessage{
		{ID: "s", Role: "system", Parts: []uiPart{{Type: "text", Text: "ignored"}}},
		{ID: "u1", Role: "user", Parts: []uiPart{{Type: "text", Text: "List apps"}}},
		{
			ID:   "a1",
			Role: "assistant",
			Parts: []uiPart{
				{Type: "text", Text: "Checking."},
				{
					Type:       "tool-platform_shell",
					ToolCallID: "call_9",
					State:      "output-available",
					Input:      json.RawMessage(`{"line":"apps"}`),
					Output:     json.RawMessage(`{"ok":true,"output":"demo"}`),
				},
				{
					Type:       "tool-platform_shell",
					ToolCallID: "call_10",
					State:      "input-available",
					Input:      json.RawMessage(`{"line":"never finished"}`),
				},
			},
		},
		{ID: "a2", Role: "assistant", Parts: []uiPart{{Type: "text", Text: "Done."}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(msgs) != 5 {
		t.Fatalf("messages len = %d: %#v", len(msgs), msgs)
	}
	if msgs[0].Role != "user" || msgs[0].Content != "List apps" {
		t.Fatalf("msg0 = %#v", msgs[0])
	}
	if msgs[1].Role != "assistant" || msgs[1].Content != "Checking." || len(msgs[1].ToolCalls) != 2 {
		t.Fatalf("msg1 = %#v", msgs[1])
	}
	call := msgs[1].ToolCalls[0]
	if call.ID != "call_9" || call.Function.Name != toolPlatformShell || call.Function.Arguments != `{"line":"apps"}` {
		t.Fatalf("tool call = %#v", call)
	}
	if msgs[2].Role != "tool" || msgs[2].ToolCallID != "call_9" || !strings.Contains(msgs[2].Content.(string), `"output":"demo"`) {
		t.Fatalf("msg2 = %#v", msgs[2])
	}
	pending := msgs[1].ToolCalls[1]
	if pending.ID != "call_10" || pending.Function.Arguments != `{"line":"never finished"}` {
		t.Fatalf("pending tool call = %#v", pending)
	}
	if msgs[3].Role != "tool" || msgs[3].ToolCallID != "call_10" || !strings.Contains(msgs[3].Content.(string), "cancelled or interrupted") {
		t.Fatalf("msg3 = %#v", msgs[3])
	}
	if msgs[4].Role != "assistant" || msgs[4].Content != "Done." {
		t.Fatalf("msg4 = %#v", msgs[4])
	}
}

func TestConvertUIMessagesRejectsUnknownRole(t *testing.T) {
	if _, err := convertUIMessages([]uiMessage{{Role: "tool", Parts: []uiPart{{Type: "text", Text: "x"}}}}); err == nil {
		t.Fatal("expected error for unsupported role")
	}
}

func TestServerToolOutputErrors(t *testing.T) {
	srv := &Server{
		runShell: func(context.Context, string) shell.Result { return shell.Result{} },
	}
	out := srv.execTool(context.Background(), "unknown", map[string]any{"line": "apps"})
	if out.OK || out.Error == "" {
		t.Fatalf("unknown tool output = %#v", out)
	}
	out = srv.execTool(context.Background(), toolPlatformShell, map[string]any{"line": "  "})
	if out.OK || out.Error == "" {
		t.Fatalf("empty line output = %#v", out)
	}
}
