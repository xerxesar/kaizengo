package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestOpenAICompleterRetriesTransientHTTPError(t *testing.T) {
	var requests atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if requests.Add(1) == 1 {
			http.Error(w, `{"error":{"message":"try again"}}`, http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintf(w, "data: {\"choices\":[{\"delta\":{\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{Provider: ProviderOpenAI, BaseURL: upstream.URL, APIKey: "secret", Model: "test-model"}
	turn, err := c.Stream(context.Background(), cfg, []roleMessage{{Role: "user", Content: "hi"}}, nil, streamCallbacks{})
	if err != nil {
		t.Fatal(err)
	}
	if turn.Content != "ok" {
		t.Fatalf("content = %q, want ok", turn.Content)
	}
	if got := requests.Load(); got != 2 {
		t.Fatalf("requests = %d, want 2", got)
	}
}

func TestOpenAICompleterStreamsReasoningAndUsage(t *testing.T) {
	var reqBody openAIStreamRequest
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&reqBody); err != nil {
			t.Errorf("decode request: %v", err)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		flusher := w.(http.Flusher)
		frames := []string{
			`{"choices":[{"delta":{"reasoning_content":"think "}}]}`,
			`{"choices":[{"delta":{"reasoning_content":"more"}}]}`,
			`{"choices":[{"delta":{"content":"answer"},"finish_reason":"stop"}]}`,
			`{"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":5,"total_tokens":17,"prompt_tokens_details":{"cached_tokens":3},"completion_tokens_details":{"reasoning_tokens":4}}}`,
		}
		for _, frame := range frames {
			fmt.Fprintf(w, "data: %s\n\n", frame)
			flusher.Flush()
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{Provider: ProviderOpenAI, BaseURL: upstream.URL, APIKey: "secret", Model: "test-model"}
	var reasoning []string
	turn, err := c.Stream(context.Background(), cfg,
		[]roleMessage{{Role: "user", Content: "hi"}},
		platformShellTools(),
		streamCallbacks{OnReasoning: func(delta string) { reasoning = append(reasoning, delta) }},
	)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(reasoning, "|") != "think |more" {
		t.Fatalf("reasoning deltas = %v", reasoning)
	}
	if turn.Reasoning != "think more" || turn.Content != "answer" {
		t.Fatalf("turn = %#v", turn)
	}
	if turn.Usage.PromptTokens != 12 || turn.Usage.CompletionTokens != 5 ||
		turn.Usage.TotalTokens != 17 || turn.Usage.ReasoningTokens != 4 || turn.Usage.CachedTokens != 3 {
		t.Fatalf("usage = %#v", turn.Usage)
	}
	if reqBody.StreamOptions == nil || !reqBody.StreamOptions.IncludeUsage {
		t.Fatalf("stream_options = %#v, want include_usage", reqBody.StreamOptions)
	}
}

func TestOpenAICompleterIdleTimeout(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
		case <-time.After(2 * time.Second):
		}
	}))
	defer upstream.Close()

	c := newOpenAICompleter()
	cfg := Config{
		Provider:          ProviderOpenAI,
		BaseURL:           upstream.URL,
		APIKey:            "secret",
		Model:             "test-model",
		StreamIdleTimeout: 50 * time.Millisecond,
	}
	_, err := c.Stream(context.Background(), cfg, []roleMessage{{Role: "user", Content: "hi"}}, nil, streamCallbacks{})
	if err == nil || !strings.Contains(err.Error(), "idle timeout") {
		t.Fatalf("err = %v, want idle timeout", err)
	}
}

func TestTestConnection(t *testing.T) {
	var gotPath, gotAuth string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotAuth = r.Header.Get("Authorization")
		if gotAuth != "Bearer good" {
			http.Error(w, `{"error":{"message":"bad key"}}`, http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"data":[{"id":"test-model"}]}`)
	}))
	defer upstream.Close()

	cfg := Config{Provider: ProviderOpenAI, BaseURL: upstream.URL, APIKey: "good", Model: "test-model"}
	if err := TestConnection(context.Background(), cfg); err != nil {
		t.Fatalf("TestConnection() = %v", err)
	}
	if gotPath != "/models" || gotAuth != "Bearer good" {
		t.Fatalf("path=%q auth=%q", gotPath, gotAuth)
	}

	cfg.APIKey = "bad"
	err := TestConnection(context.Background(), cfg)
	if err == nil || !strings.Contains(err.Error(), "authentication failed") {
		t.Fatalf("bad key err = %v", err)
	}

	unconfigured := Config{}
	if err := TestConnection(context.Background(), unconfigured); err == nil {
		t.Fatal("unconfigured TestConnection should fail")
	}
}

func TestFriendlyProviderError(t *testing.T) {
	cases := []struct {
		err  error
		want string
	}{
		{&providerHTTPError{Status: http.StatusUnauthorized, Message: "bad key"}, "authentication failed"},
		{&providerHTTPError{Status: http.StatusTooManyRequests, Message: "slow down"}, "rate limit"},
		{&providerHTTPError{Status: http.StatusServiceUnavailable, Message: "down"}, "unavailable"},
		{errors.New("maximum context length exceeded"), "context window"},
		{errors.New("provider stream idle timeout after 90s"), "stopped responding"},
	}
	for _, tc := range cases {
		if got := friendlyProviderError(tc.err); !strings.Contains(got, tc.want) {
			t.Errorf("friendlyProviderError(%v) = %q, want containing %q", tc.err, got, tc.want)
		}
	}
}

func TestSSEKeepaliveWritesComments(t *testing.T) {
	rec := httptest.NewRecorder()
	sse := newSSEWriter(rec)
	stop := sse.startKeepalive(5 * time.Millisecond)
	time.Sleep(25 * time.Millisecond)
	stop()
	sse.done()

	if !strings.Contains(rec.Body.String(), ": keepalive") {
		t.Fatalf("keepalive comment missing: %q", rec.Body.String())
	}
}
