package ai

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
)

func readAgentLogLines(t *testing.T, path string) []map[string]any {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var lines []map[string]any
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 256*1024), 8*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var entry map[string]any
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			t.Fatalf("invalid agent.log line: %v\n%s", err, line)
		}
		lines = append(lines, entry)
	}
	if err := scanner.Err(); err != nil {
		t.Fatal(err)
	}
	return lines
}

func TestAgentLoggerWritesFullEventsAndPrincipal(t *testing.T) {
	path := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv(agentLogPathEnv, path)
	s := &Server{agentLog: newAgentLogger()}
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{
		UserID: "user-1", OrgID: "org-1", Email: "ada@example.test", Name: "Ada",
	})
	long := strings.Repeat("x", 6000)
	s.logEvent(ctx, "test.event", "ses_1", map[string]any{
		"blob":   long,
		"nested": map[string]any{"k": "v"},
	})
	lines := readAgentLogLines(t, path)
	if len(lines) != 1 {
		t.Fatalf("lines = %d", len(lines))
	}
	entry := lines[0]
	if entry["event"] != "test.event" || entry["sessionId"] != "ses_1" ||
		entry["userId"] != "user-1" || entry["orgId"] != "org-1" ||
		entry["userEmail"] != "ada@example.test" || entry["userName"] != "Ada" {
		t.Fatalf("entry metadata = %#v", entry)
	}
	if entry["blob"] != long {
		t.Fatalf("long field was truncated: len=%d", len(strings.TrimSpace(entry["blob"].(string))))
	}
}

func TestAgentLoggerPathOffDisables(t *testing.T) {
	t.Setenv(agentLogPathEnv, "off")
	if newAgentLogger() != nil {
		t.Fatal("off should disable agent logger")
	}
}

func TestAuditToolExecutionWritesFullInputAndOutput(t *testing.T) {
	path := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv(agentLogPathEnv, path)
	s := &Server{agentLog: newAgentLogger()}
	longInput := strings.Repeat("i", maxAuditInputChars+1500)
	bigData := strings.Repeat("d", 3000)
	out := toolOutput{OK: true, Output: "done", Data: map[string]any{"big": bigData}}
	s.auditToolExecution(context.Background(), "ses_tool", "platform_shell", longInput, "auto", out, 42*time.Millisecond)

	lines := readAgentLogLines(t, path)
	if len(lines) != 1 {
		t.Fatalf("lines = %d", len(lines))
	}
	entry := lines[0]
	if entry["event"] != "tool.execution" || entry["tool"] != "platform_shell" || entry["decision"] != "auto" {
		t.Fatalf("entry = %#v", entry)
	}
	if entry["input"] != longInput {
		t.Fatalf("tool input truncated: %d chars", len(entry["input"].(string)))
	}
	output, _ := entry["output"].(map[string]any)
	data, _ := output["data"].(map[string]any)
	if data["big"] != bigData {
		t.Fatalf("tool output data truncated: %#v", output)
	}
}

func TestHandleChatWritesDetailedAgentLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv(agentLogPathEnv, path)
	provider := &scriptedProvider{turns: []assistantTurn{{
		Content:      "Hello from the assistant.",
		FinishReason: "stop",
		Usage:        streamUsage{PromptTokens: 12, CompletionTokens: 5, TotalTokens: 17},
	}}}
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "secret-key-value", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		agentLog: newAgentLogger(),
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"id":"ses_log","messages":[{"role":"user","parts":[{"type":"text","text":"Say hello"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1", Email: "ada@example.test"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", rec.Code, rec.Body.String())
	}

	lines := readAgentLogLines(t, path)
	events := make([]string, 0, len(lines))
	byEvent := map[string]map[string]any{}
	for _, entry := range lines {
		name, _ := entry["event"].(string)
		events = append(events, name)
		byEvent[name] = entry
	}
	for _, want := range []string{"chat.request", "chat.prompt", "model.request", "model.response", "chat.usage", "chat.end"} {
		if _, ok := byEvent[want]; !ok {
			t.Fatalf("agent.log missing %q; events=%v", want, events)
		}
	}
	reqEntry := byEvent["chat.request"]
	cfg, _ := reqEntry["config"].(map[string]any)
	if cfg["model"] != "test-model" || cfg["hasApiKey"] != true {
		t.Fatalf("config = %#v", cfg)
	}
	raw := string(mustJSON(t, reqEntry))
	if strings.Contains(raw, "secret-key-value") {
		t.Fatalf("agent.log leaked API key: %s", raw)
	}
	if byEvent["model.response"]["content"] != "Hello from the assistant." {
		t.Fatalf("model.response = %#v", byEvent["model.response"])
	}
	if byEvent["chat.end"]["assistantText"] != "Hello from the assistant." {
		t.Fatalf("chat.end = %#v", byEvent["chat.end"])
	}
	usage, _ := byEvent["chat.usage"]["usage"].(map[string]any)
	if usage["totalTokens"] != float64(17) {
		t.Fatalf("usage = %#v", usage)
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
