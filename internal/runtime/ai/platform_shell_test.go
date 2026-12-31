package ai

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/shell"
)

func TestPlatformCommandLinesValidation(t *testing.T) {
	lines, err := platformCommandLines(map[string]any{
		"commands": []any{"query demo.a", "  describe demo.a  "},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 2 || lines[0] != "query demo.a" || lines[1] != "describe demo.a" {
		t.Fatalf("lines = %#v", lines)
	}

	lines, err = platformCommandLines(map[string]any{"line": "apps"})
	if err != nil || len(lines) != 1 || lines[0] != "apps" {
		t.Fatalf("legacy line = %#v, err = %v", lines, err)
	}

	tooMany := make([]any, maxBatchCommands+1)
	for i := range tooMany {
		tooMany[i] = "apps"
	}
	cases := []struct {
		name  string
		input map[string]any
		want  string
	}{
		{"both", map[string]any{"line": "apps", "commands": []any{"apps"}}, "not both"},
		{"empty array", map[string]any{"commands": []any{}}, "must not be empty"},
		{"empty item", map[string]any{"commands": []any{"apps", "  "}}, "commands[1] must not be empty"},
		{"wrong type", map[string]any{"commands": "apps"}, "array of strings"},
		{"non-string item", map[string]any{"commands": []any{"apps", 42}}, "commands[1] must be a string"},
		{"too many", map[string]any{"commands": tooMany}, "at most"},
		{"missing", map[string]any{}, "non-empty `commands`"},
	}
	for _, tc := range cases {
		if _, err := platformCommandLines(tc.input); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: err = %v, want containing %q", tc.name, err, tc.want)
		}
	}
}

func TestToolNeedsApprovalBatch(t *testing.T) {
	if toolNeedsApproval(toolPlatformShell, map[string]any{
		"commands": []any{"query demo.a", "describe demo.a"},
	}) {
		t.Fatal("read-only batch should not need approval")
	}
	if !toolNeedsApproval(toolPlatformShell, map[string]any{
		"commands": []any{"query demo.a", "run demo.update id=1"},
	}) {
		t.Fatal("batch containing a mutation should need approval")
	}
	if toolNeedsApproval(toolPlatformShell, map[string]any{"commands": "bad"}) {
		t.Fatal("invalid batch input should not need approval")
	}
}

func TestExecToolBatchRunsReadOnlyCommandsConcurrently(t *testing.T) {
	lines := []string{"query demo.a", "query demo.b"}
	started := make(chan string, len(lines))
	release := make(chan struct{})
	srv := &Server{
		runShell: func(_ context.Context, line string) shell.Result {
			started <- line
			<-release
			return shell.Result{
				OK:     true,
				Output: line + " output",
				Data:   map[string]any{"query": line},
			}
		},
	}

	done := make(chan toolOutput, 1)
	go func() {
		done <- srv.execTool(context.Background(), toolPlatformShell, map[string]any{"commands": lines})
	}()

	seen := map[string]bool{}
	for range lines {
		select {
		case line := <-started:
			seen[line] = true
		case <-time.After(2 * time.Second):
			t.Fatal("batch commands did not start concurrently")
		}
	}
	close(release)

	var out toolOutput
	select {
	case out = <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("batch did not finish")
	}
	if !out.OK || out.Changed || len(out.Results) != 2 {
		t.Fatalf("batch output = %#v", out)
	}
	for i, want := range lines {
		if !seen[want] {
			t.Fatalf("missing concurrent start for %q", want)
		}
		if out.Results[i].Line != want || !out.Results[i].OK || out.Results[i].Output != want+" output" {
			t.Fatalf("result %d = %#v", i, out.Results[i])
		}
	}
}

func TestExecToolBatchMutationsRunSequentiallyInOrder(t *testing.T) {
	lines := []string{"query demo.a", "run demo.update id=1", "query demo.b"}
	var order []string
	srv := &Server{
		runShell: func(_ context.Context, line string) shell.Result {
			order = append(order, line)
			return shell.Result{OK: true, Output: "ok"}
		},
	}
	out := srv.execTool(context.Background(), toolPlatformShell, map[string]any{"commands": lines})
	if !out.OK || !out.Changed || len(out.Results) != 3 {
		t.Fatalf("batch output = %#v", out)
	}
	if strings.Join(order, "|") != strings.Join(lines, "|") {
		t.Fatalf("execution order = %v, want %v", order, lines)
	}
	if !out.Results[1].Changed || out.Results[0].Changed || out.Results[2].Changed {
		t.Fatalf("per-command changed flags = %#v", out.Results)
	}
}

func TestExecToolBatchReportsPartialFailure(t *testing.T) {
	srv := &Server{
		runShell: func(_ context.Context, line string) shell.Result {
			if line == "query demo.fail" {
				return shell.Result{OK: false, Output: "error: no such operation"}
			}
			return shell.Result{OK: true, Output: "ok"}
		},
	}
	out := srv.execTool(context.Background(), toolPlatformShell, map[string]any{
		"commands": []any{"query demo.a", "query demo.fail"},
	})
	if out.OK {
		t.Fatalf("batch should fail: %#v", out)
	}
	if !strings.Contains(out.Error, "1 of 2 commands failed") || !strings.Contains(out.Error, "no such operation") {
		t.Fatalf("batch error = %q", out.Error)
	}
	if len(out.Results) != 2 || !out.Results[0].OK || out.Results[1].OK {
		t.Fatalf("batch results = %#v", out.Results)
	}
}

func TestHandleChatPausesBatchContainingMutationForApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		FinishReason: "tool_calls",
		ToolCalls: []toolCall{{
			ID:   "call_1",
			Type: "function",
			Function: toolFunction{
				Name:      toolPlatformShell,
				Arguments: `{"commands":["query demo.a","run demo.update id=1"]}`,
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
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Query and update"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if ran != 0 {
		t.Fatalf("batch ran %d commands before approval", ran)
	}
	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if !containsSubsequence(types, []string{"tool-input-available", "tool-approval-request", "finish-step", "finish"}) {
		t.Fatalf("event sequence = %v", types)
	}
	if containsSubsequence(types, []string{"tool-output-available"}) {
		t.Fatalf("batch output streamed before approval: %v", types)
	}
}

func TestHandleChatResumesApprovedBatch(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Done.",
		FinishReason: "stop",
	}}}
	var order []string
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider:  provider,
		approvals: newApprovalStore(),
		runShell: func(_ context.Context, line string) shell.Result {
			order = append(order, line)
			if strings.HasPrefix(line, "run ") {
				return shell.Result{OK: true, Output: "updated"}
			}
			return shell.Result{OK: true, Output: "items"}
		},
	}
	srv.approvals.issue(&auth.Principal{UserID: "u1", OrgID: "o1"}, "appr_1", "call_1", toolPlatformShell, map[string]any{
		"commands": []any{"query demo.a", "run demo.update id=1"},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{
		"messageId":"a1",
		"messages":[
			{"id":"u1","role":"user","parts":[{"type":"text","text":"Query and update"}]},
			{"id":"a1","role":"assistant","parts":[
				{"type":"tool-platform_shell","toolCallId":"call_1","state":"approval-responded",
				 "input":{"commands":["query demo.a","run demo.update id=1"]},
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
	if strings.Join(order, "|") != "query demo.a|run demo.update id=1" {
		t.Fatalf("execution order = %v", order)
	}
	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if !containsSubsequence(types, []string{"start", "tool-output-available", "start-step", "text-start", "text-end", "finish"}) {
		t.Fatalf("event sequence = %v", types)
	}
	var foundResults bool
	for _, event := range events {
		if event["type"] != "tool-output-available" || event["preliminary"] == true {
			continue
		}
		output, _ := event["output"].(map[string]any)
		results, _ := output["results"].([]any)
		if output["ok"] == true && output["changed"] == true && len(results) == 2 {
			foundResults = true
		}
	}
	if !foundResults {
		t.Fatalf("missing batch results in output: %v", events)
	}
}
