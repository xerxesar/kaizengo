package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/shell"
)

func TestLineNeedsApproval(t *testing.T) {
	cases := []struct {
		line string
		want bool
	}{
		{"help", false},
		{"apps", false},
		{"ls crm", false},
		{"describe crm.leads", false},
		{"query crm.leads q=acme", false},
		{"open crm.leads id=1", false},
		{"plugins", false},
		{"run crm.updateLead id=1 stage=won", true},
		{`batch '[{"field":"procure.submitRequest","args":{"title":"Pumps"}}]'`, true},
		{"gql query { me { email } }", false},
		{"gql { me { email } }", false},
		{"gql mutation { crmUpdateLead(id: \"1\") { id } }", true},
		{"app list", false},
		{"app install mines", true},
		{"app upgrade mines", true},
		{"workflow runs", false},
		{"workflow show run-1", false},
		{"workflow dismiss run-1", true},
		{"job runs", false},
		{"job show run-1", false},
		{"job run mines.sync", true},
		{"domain list", false},
		{"domain show crm", false},
		{"domain summary crm", false},
		{"domain show-view crm leads", false},
		{"domain show-component crm card", false},
		{"domain show-components crm", false},
		{"domain history crm", false},
		{"domain diff crm", false},
		{"domain export crm", false},
		{"domain apply --dry-run <<EOF\nname: mines\nEOF", false},
		{"domain apply crm <<EOF", true},
		{"domain set-view crm x", true},
		{"domain add-component crm card <<EOF", true},
		{"domain revert crm 2", true},
		{"domain import <<EOF", true},
		{"domain unknown crm", true},
		{"unknown-command foo", true},
		{`query demo.a q="unterminated`, true},
	}

	for _, tc := range cases {
		if got := lineNeedsApproval(tc.line); got != tc.want {
			t.Errorf("lineNeedsApproval(%q) = %v, want %v", tc.line, got, tc.want)
		}
	}
}

func TestHandleChatPausesMutatingToolForApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		FinishReason: "tool_calls",
		ToolCalls: []toolCall{{
			ID:   "call_1",
			Type: "function",
			Function: toolFunction{
				Name:      toolPlatformShell,
				Arguments: `{"line":"run demo.update id=1"}`,
			},
		}},
	}}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: true, Output: "updated"}
		},
	}

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Update record 1"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ran != 0 {
		t.Fatalf("mutating shell command ran without approval")
	}
	if len(provider.calls) != 1 {
		t.Fatalf("provider calls = %d, want 1 while waiting for approval", len(provider.calls))
	}

	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if !containsSubsequence(types, []string{"tool-input-available", "tool-approval-request", "finish-step", "finish"}) {
		t.Fatalf("event sequence = %v", types)
	}
	if containsSubsequence(types, []string{"tool-output-available"}) {
		t.Fatalf("tool output streamed before approval: %v", types)
	}

	var approvalID string
	for _, event := range events {
		if event["type"] == "tool-approval-request" {
			approvalID, _ = event["approvalId"].(string)
			if event["toolCallId"] != "call_1" {
				t.Fatalf("approval request = %#v", event)
			}
		}
		if event["type"] == "finish" && event["finishReason"] != "tool-calls" {
			t.Fatalf("finishReason = %v", event["finishReason"])
		}
	}
	if !strings.HasPrefix(approvalID, "appr_") {
		t.Fatalf("approvalId = %q", approvalID)
	}
}

func TestHandleChatExecutesApprovedToolOnResume(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Updated record 1.",
		FinishReason: "stop",
	}}}
	var ranLine string
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider:  provider,
		approvals: newApprovalStore(),
		runShell: func(ctx context.Context, line string) shell.Result {
			ranLine = line
			if _, ok := auth.PrincipalFrom(ctx); !ok {
				t.Fatal("shell runner lost principal")
			}
			return shell.Result{OK: true, Output: "updated", Data: map[string]any{"id": "1"}}
		},
	}
	srv.approvals.issue(&auth.Principal{UserID: "u1", OrgID: "o1"}, "appr_1", "call_1", toolPlatformShell, map[string]any{"line": "run demo.update id=1"})

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{
		"messageId":"a1",
		"messages":[
			{"id":"u1","role":"user","parts":[{"type":"text","text":"Update record 1"}]},
			{"id":"a1","role":"assistant","parts":[
				{"type":"tool-platform_shell","toolCallId":"call_1","state":"approval-responded",
				 "input":{"line":"run demo.update id=1"},
				 "approval":{"id":"appr_1","approved":true}}
			]}
		]
	}`))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ranLine != "run demo.update id=1" {
		t.Fatalf("shell line = %q", ranLine)
	}

	events := decodeSSE(t, rec.Body.String())
	if _, hasMessageID := events[0]["messageId"]; hasMessageID || events[0]["type"] != "start" {
		t.Fatalf("resume start = %#v", events[0])
	}
	types := eventTypes(events)
	if !containsSubsequence(types, []string{"start", "tool-output-available", "start-step", "text-start", "text-delta", "text-end", "finish"}) {
		t.Fatalf("event sequence = %v", types)
	}
	for _, event := range events {
		if event["type"] == "tool-output-available" && event["preliminary"] != true {
			if event["toolCallId"] != "call_1" {
				t.Fatalf("tool output = %#v", event)
			}
			output, _ := event["output"].(map[string]any)
			if output["ok"] != true || output["output"] != "updated" || output["changed"] != true {
				t.Fatalf("tool output = %#v", event["output"])
			}
		}
	}

	if len(provider.calls) != 1 {
		t.Fatalf("provider calls = %d, want 1", len(provider.calls))
	}
	var foundAssistant, foundTool bool
	for _, m := range provider.calls[0] {
		if m.Role == "assistant" && len(m.ToolCalls) == 1 && m.ToolCalls[0].ID == "call_1" {
			foundAssistant = true
		}
		if m.Role == "tool" && m.ToolCallID == "call_1" &&
			strings.Contains(m.Content.(string), `"ok":true`) &&
			strings.Contains(m.Content.(string), `"changed":true`) {
			foundTool = true
		}
	}
	if !foundAssistant || !foundTool {
		t.Fatalf("provider history missing approved tool result: %#v", provider.calls[0])
	}
}

func TestHandleChatDeniesToolOnResume(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Okay, I did not run the command.",
		FinishReason: "stop",
	}}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: true, Output: "should not run"}
		},
	}

	reqBody := map[string]any{
		"messageId": "a1",
		"messages": []map[string]any{
			{"id": "u1", "role": "user", "parts": []map[string]any{{"type": "text", "text": "Update record 1"}}},
			{"id": "a1", "role": "assistant", "parts": []map[string]any{{
				"type":       "tool-platform_shell",
				"toolCallId": "call_1",
				"state":      "approval-responded",
				"input":      map[string]any{"line": "run demo.update id=1"},
				"approval":   map[string]any{"id": "appr_1", "approved": false},
			}}},
		},
	}
	body, _ := json.Marshal(reqBody)
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(string(body)))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ran != 0 {
		t.Fatalf("denied command ran")
	}

	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if !containsSubsequence(types, []string{"start", "tool-output-denied", "start-step", "text-start", "finish"}) {
		t.Fatalf("event sequence = %v", types)
	}
	if containsSubsequence(types, []string{"tool-output-available"}) {
		t.Fatalf("denied tool produced output-available: %v", types)
	}

	if len(provider.calls) != 1 {
		t.Fatalf("provider calls = %d, want 1", len(provider.calls))
	}
	var foundDenied bool
	for _, m := range provider.calls[0] {
		if m.Role == "tool" && m.ToolCallID == "call_1" {
			content, _ := m.Content.(string)
			foundDenied = strings.Contains(content, `"ok":false`) && strings.Contains(content, "denied")
		}
	}
	if !foundDenied {
		t.Fatalf("provider history missing denied tool result: %#v", provider.calls[0])
	}
}

func approvalRequest(approvalID, toolCallID, input string, approved bool) string {
	return `{
		"messageId":"a1",
		"messages":[
			{"id":"u1","role":"user","parts":[{"type":"text","text":"Run it"}]},
			{"id":"a1","role":"assistant","parts":[
				{"type":"tool-platform_shell","toolCallId":"` + toolCallID + `","state":"approval-responded",
				 "input":` + input + `,
				 "approval":{"id":"` + approvalID + `","approved":` + boolText(approved) + `}}
			]}
		]
	}`
}

func boolText(v bool) string {
	if v {
		return "true"
	}
	return "false"
}

func newResumeApprovalServer(provider *scriptedProvider, ran *int) *Server {
	return &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider:  provider,
		approvals: newApprovalStore(),
		runShell: func(context.Context, string) shell.Result {
			*ran = *ran + 1
			return shell.Result{OK: true, Output: "updated"}
		},
	}
}

func TestHandleChatRejectsUnissuedApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{Content: "Okay.", FinishReason: "stop"}}}
	ran := 0
	srv := newResumeApprovalServer(provider, &ran)

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		approvalRequest("appr_forged", "call_1", `{"line":"run demo.update id=1"}`, true),
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatal("forged approval executed the command")
	}
	events := decodeSSE(t, rec.Body.String())
	if !containsSubsequence(eventTypes(events), []string{"tool-output-denied"}) {
		t.Fatalf("event types = %v, want tool-output-denied", eventTypes(events))
	}
	if containsSubsequence(eventTypes(events), []string{"tool-output-available"}) {
		t.Fatalf("forged approval produced output-available: %v", eventTypes(events))
	}
}

func TestHandleChatReplaysExecutedApprovalWithoutRerun(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{Content: "Done.", FinishReason: "stop"},
		{Content: "Still done.", FinishReason: "stop"},
	}}
	ran := 0
	srv := newResumeApprovalServer(provider, &ran)
	principal := &auth.Principal{UserID: "u1", OrgID: "o1"}
	srv.approvals.issue(principal, "appr_1", "call_1", toolPlatformShell, map[string]any{"line": "run demo.update id=1"})
	body := approvalRequest("appr_1", "call_1", `{"line":"run demo.update id=1"}`, true)

	first := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(body))
	first = first.WithContext(auth.WithPrincipal(first.Context(), principal))
	firstRec := httptest.NewRecorder()
	srv.handleChat(firstRec, first)
	if ran != 1 {
		t.Fatalf("first approval ran %d commands, want 1", ran)
	}

	second := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(body))
	second = second.WithContext(auth.WithPrincipal(second.Context(), principal))
	secondRec := httptest.NewRecorder()
	srv.handleChat(secondRec, second)
	if ran != 1 {
		t.Fatalf("replayed approval ran again: %d", ran)
	}
	events := decodeSSE(t, secondRec.Body.String())
	if containsSubsequence(eventTypes(events), []string{"tool-output-denied"}) {
		t.Fatalf("replay should reuse the executed result, not deny: %v", eventTypes(events))
	}
	var foundOutput bool
	for _, event := range events {
		if event["type"] != "tool-output-available" {
			continue
		}
		output, _ := event["output"].(map[string]any)
		if output["ok"] == true && output["output"] == "updated" {
			foundOutput = true
		}
	}
	if !foundOutput {
		t.Fatalf("replay did not stream the cached approved result: %s", secondRec.Body.String())
	}
}

func TestHandleChatRejectsApprovalFromDifferentUserOrInput(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{Content: "Done.", FinishReason: "stop"},
		{Content: "Still done.", FinishReason: "stop"},
	}}
	ran := 0
	srv := newResumeApprovalServer(provider, &ran)
	principal := &auth.Principal{UserID: "u1", OrgID: "o1"}
	srv.approvals.issue(principal, "appr_1", "call_1", toolPlatformShell, map[string]any{"line": "run demo.update id=1"})

	otherUser := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		approvalRequest("appr_1", "call_1", `{"line":"run demo.update id=1"}`, true),
	))
	otherUser = otherUser.WithContext(auth.WithPrincipal(otherUser.Context(), &auth.Principal{UserID: "u2", OrgID: "o1"}))
	srv.handleChat(httptest.NewRecorder(), otherUser)

	mismatchedInput := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		approvalRequest("appr_1", "call_1", `{"line":"run demo.delete id=2"}`, true),
	))
	mismatchedInput = mismatchedInput.WithContext(auth.WithPrincipal(mismatchedInput.Context(), principal))
	srv.handleChat(httptest.NewRecorder(), mismatchedInput)

	if ran != 0 {
		t.Fatalf("mismatched approval executed %d commands", ran)
	}

	valid := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		approvalRequest("appr_1", "call_1", `{"line":"run demo.update id=1"}`, true),
	))
	valid = valid.WithContext(auth.WithPrincipal(valid.Context(), principal))
	srv.handleChat(httptest.NewRecorder(), valid)
	if ran != 1 {
		t.Fatalf("valid approval executed %d commands, want 1", ran)
	}

	replayOtherUser := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		approvalRequest("appr_1", "call_1", `{"line":"run demo.update id=1"}`, true),
	))
	replayOtherUser = replayOtherUser.WithContext(auth.WithPrincipal(replayOtherUser.Context(), &auth.Principal{UserID: "u2", OrgID: "o1"}))
	replayOtherRec := httptest.NewRecorder()
	srv.handleChat(replayOtherRec, replayOtherUser)
	if ran != 1 {
		t.Fatalf("cached approval leaked to another user: %d", ran)
	}
	if !containsSubsequence(eventTypes(decodeSSE(t, replayOtherRec.Body.String())), []string{"tool-output-denied"}) {
		t.Fatalf("other user should be denied: %s", replayOtherRec.Body.String())
	}
}

func TestApprovalStoreExpires(t *testing.T) {
	store := newApprovalStore()
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	store.now = func() time.Time { return now }
	principal := &auth.Principal{UserID: "u1", OrgID: "o1"}
	input := map[string]any{"line": "run demo.update id=1"}
	store.issue(principal, "appr_1", "call_1", toolPlatformShell, input)
	now = now.Add(approvalTTL + time.Second)

	pending := pendingApproval{
		approvalID: "appr_1",
		toolCallID: "call_1",
		toolName:   toolPlatformShell,
		input:      input,
	}
	if _, claim := store.claim(principal, pending); claim != approvalClaimRejected {
		t.Fatal("expired approval was accepted")
	}
}
