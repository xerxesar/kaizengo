package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenAICompleterStreamsTextAndToolCalls(t *testing.T) {
	var sawAuth, sawPath string
	var reqBody openAIStreamRequest
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawAuth = r.Header.Get("Authorization")
		sawPath = r.URL.Path
		if err := json.NewDecoder(r.Body).Decode(&reqBody); err != nil {
			t.Errorf("decode request: %v", err)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		frames := []string{
			`{"choices":[{"delta":{"content":"Hel"}}]}`,
			`{"choices":[{"delta":{"content":"lo"}}]}`,
			`{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"platform_","arguments":"{\"line\":"}}]}}]}`,
			`{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"shell","arguments":"\"apps\"}"}}]},"finish_reason":"tool_calls"}]}`,
		}
		for _, frame := range frames {
			fmt.Fprintf(w, "data: %s\n\n", frame)
			flusher.Flush()
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{BaseURL: upstream.URL, APIKey: "secret", Model: "test-model"}
	var deltas []string
	turn, err := c.Stream(context.Background(), cfg,
		[]roleMessage{{Role: "user", Content: "hi"}},
		platformShellTools(),
		streamCallbacks{OnText: func(d string) { deltas = append(deltas, d) }},
	)
	if err != nil {
		t.Fatal(err)
	}
	if sawAuth != "Bearer secret" {
		t.Fatalf("auth header = %q", sawAuth)
	}
	if sawPath != "/chat/completions" {
		t.Fatalf("path = %q", sawPath)
	}
	if !reqBody.Stream || reqBody.Model != "test-model" || len(reqBody.Tools) != 1 || reqBody.ToolChoice != "auto" {
		t.Fatalf("request body = %#v", reqBody)
	}
	if turn.Content != "Hello" {
		t.Fatalf("content = %q", turn.Content)
	}
	if strings.Join(deltas, "|") != "Hel|lo" {
		t.Fatalf("deltas = %v", deltas)
	}
	if turn.FinishReason != "tool_calls" {
		t.Fatalf("finish reason = %q", turn.FinishReason)
	}
	if len(turn.ToolCalls) != 1 {
		t.Fatalf("tool calls = %#v", turn.ToolCalls)
	}
	call := turn.ToolCalls[0]
	if call.ID != "call_1" || call.Function.Name != "platform_shell" || call.Function.Arguments != `{"line":"apps"}` {
		t.Fatalf("tool call = %#v", call)
	}
}

func TestOpenAICompleterSurfacesHTTPError(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":{"message":"invalid api key"}}`, http.StatusUnauthorized)
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{BaseURL: upstream.URL, APIKey: "bad", Model: "m"}
	_, err := c.Stream(context.Background(), cfg, []roleMessage{{Role: "user", Content: "hi"}}, nil, streamCallbacks{})
	if err == nil || !strings.Contains(err.Error(), "HTTP 401") || !strings.Contains(err.Error(), "invalid api key") {
		t.Fatalf("err = %v", err)
	}
}

func TestOpenRouterCompleterSendsProviderHeaders(t *testing.T) {
	var gotTitle, gotReferer, gotAuth string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotTitle = r.Header.Get("X-Title")
		gotReferer = r.Header.Get("HTTP-Referer")
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{
		Provider: ProviderOpenRouter,
		BaseURL:  upstream.URL,
		APIKey:   "sk-or-test",
		Model:    "openai/gpt-4o-mini",
		Referer:  "https://kaizen.example/app",
	}
	turn, err := c.Stream(context.Background(), cfg, []roleMessage{{Role: "user", Content: "hi"}}, platformShellTools(), streamCallbacks{})
	if err != nil {
		t.Fatal(err)
	}
	if turn.Content != "ok" {
		t.Fatalf("content = %q", turn.Content)
	}
	if gotTitle != "KaizenGo" || gotReferer != "https://kaizen.example/app" || gotAuth != "Bearer sk-or-test" {
		t.Fatalf("headers: title=%q referer=%q auth=%q", gotTitle, gotReferer, gotAuth)
	}
}

func TestLoadConfig(t *testing.T) {
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS", "KaizenGo_AI_TOOL_TIMEOUT_SECONDS", "KaizenGo_AI_REFERER",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_CONFIG", filepath.Join(t.TempDir(), "ai.json"))

	cfg := LoadConfig()
	if cfg.Configured() {
		t.Fatalf("default config should not be configured: %#v", cfg)
	}
	if cfg.EffectiveProvider() != ProviderOpenAI || cfg.BaseURL != defaultOpenAIBaseURL || cfg.Model != defaultOpenAIModel {
		t.Fatalf("defaults = %#v", cfg)
	}
	if cfg.MissingReason() == "" {
		t.Fatal("expected missing reason")
	}

	t.Setenv("KaizenGo_AI_API_KEY", "key")
	t.Setenv("KaizenGo_AI_MODEL", "my-model")
	t.Setenv("KaizenGo_AI_MAX_STEPS", "99")
	cfg = LoadConfig()
	if !cfg.Configured() || cfg.Model != "my-model" || cfg.MaxSteps != maxStepsCap {
		t.Fatalf("configured = %#v", cfg)
	}

	for _, key := range []string{"KaizenGo_AI_API_KEY", "KaizenGo_AI_MODEL", "KaizenGo_AI_MAX_STEPS"} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_BASE_URL", "http://127.0.0.1:11434/v1/")
	t.Setenv("KaizenGo_AI_MODEL", "llama3")
	cfg = LoadConfig()
	if !cfg.Configured() || cfg.BaseURL != "http://127.0.0.1:11434/v1" || cfg.EffectiveProvider() != ProviderCustom {
		t.Fatalf("local config = %#v", cfg)
	}
}

func TestLoadConfigOpenRouterDefaults(t *testing.T) {
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_CONFIG", filepath.Join(t.TempDir(), "ai.json"))
	t.Setenv("KaizenGo_AI_PROVIDER", "openrouter")

	cfg := LoadConfig()
	if cfg.EffectiveProvider() != ProviderOpenRouter || cfg.BaseURL != defaultOpenRouterBaseURL || cfg.Model != defaultOpenRouterModel {
		t.Fatalf("openrouter defaults = %#v", cfg)
	}
	if cfg.Configured() {
		t.Fatalf("openrouter without key should not be configured: %#v", cfg)
	}
	if !strings.Contains(cfg.MissingReason(), "OpenRouter") {
		t.Fatalf("missing reason = %q", cfg.MissingReason())
	}

	t.Setenv("OPENROUTER_API_KEY", "sk-or-test")
	cfg = LoadConfig()
	if !cfg.Configured() || cfg.APIKey != "sk-or-test" {
		t.Fatalf("openrouter configured = %#v", cfg)
	}
}

func TestOpenCodeGoCompleterSendsSessionHeaders(t *testing.T) {
	var gotSession, gotClient, gotUA, gotAuth string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotSession = r.Header.Get("x-opencode-session")
		gotClient = r.Header.Get("x-opencode-client")
		gotUA = r.Header.Get("User-Agent")
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{
		Provider:  ProviderOpenCodeGo,
		BaseURL:   upstream.URL,
		APIKey:    "oc_sk_test",
		Model:     defaultOpenCodeGoModel,
		SessionID: "ses_test_123",
	}
	turn, err := c.Stream(context.Background(), cfg, []roleMessage{{Role: "user", Content: "hi"}}, platformShellTools(), streamCallbacks{})
	if err != nil {
		t.Fatal(err)
	}
	if turn.Content != "ok" {
		t.Fatalf("content = %q", turn.Content)
	}
	if gotSession != "ses_test_123" || gotClient != "kaizengo" || gotUA != "KaizenGo/1.0" || gotAuth != "Bearer oc_sk_test" {
		t.Fatalf("headers: session=%q client=%q ua=%q auth=%q", gotSession, gotClient, gotUA, gotAuth)
	}
}

func TestLoadConfigOpenCodeGoDefaults(t *testing.T) {
	for _, key := range []string{
		"KaizenGo_AI_PROVIDER", "OPENAI_PROVIDER", "KaizenGo_AI_BASE_URL", "OPENAI_BASE_URL", "OPENCODE_GO_BASE_URL",
		"KaizenGo_AI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "OPENCODE_GO_API_KEY", "OPENCODE_API_KEY",
		"KaizenGo_AI_MODEL", "OPENAI_MODEL", "OPENROUTER_MODEL", "OPENCODE_GO_MODEL", "OPENCODE_MODEL",
		"KaizenGo_AI_MAX_STEPS",
	} {
		t.Setenv(key, "")
	}
	t.Setenv("KaizenGo_AI_CONFIG", filepath.Join(t.TempDir(), "ai.json"))
	t.Setenv("KaizenGo_AI_PROVIDER", "opencode-go")
	t.Setenv("OPENCODE_API_KEY", "oc_sk_env")

	cfg := LoadConfig()
	if cfg.EffectiveProvider() != ProviderOpenCodeGo ||
		cfg.BaseURL != defaultOpenCodeGoBaseURL ||
		cfg.Model != defaultOpenCodeGoModel ||
		cfg.APIKey != "oc_sk_env" ||
		!cfg.Configured() {
		t.Fatalf("opencode-go config = %#v", cfg)
	}
}
