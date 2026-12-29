package ai

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"kaizengo/internal/host/auth"
)

func TestLoadChatLimitsFromEnv(t *testing.T) {
	t.Setenv("KaizenGo_AI_RATE_LIMIT_PER_MIN", "12")
	t.Setenv("KaizenGo_AI_MAX_CONCURRENCY", "3")
	t.Setenv("KaizenGo_AI_MAX_BODY_MB", "5")
	t.Setenv("KaizenGo_AI_MAX_MESSAGES", "40")

	got := loadChatLimits()
	want := chatLimits{
		rateLimitPerMinute: 12,
		maxConcurrent:      3,
		maxRequestBodyMB:   5,
		maxRequestMessages: 40,
	}
	if got != want {
		t.Fatalf("loadChatLimits() = %#v, want %#v", got, want)
	}
}

func TestChatLimiterRefillsAndLimitsPerUser(t *testing.T) {
	limiter := newChatLimiter(2)
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	limiter.now = func() time.Time { return now }

	if ok, _ := limiter.allow("u1"); !ok {
		t.Fatal("first request should be allowed")
	}
	if ok, _ := limiter.allow("u1"); !ok {
		t.Fatal("second request should be allowed")
	}
	if ok, retry := limiter.allow("u1"); ok || retry <= 0 {
		t.Fatalf("third request = (%v, %v), want denied with retry delay", ok, retry)
	}
	if ok, _ := limiter.allow("u2"); !ok {
		t.Fatal("other users must have independent buckets")
	}

	now = now.Add(30 * time.Second) // refills one token at 2/min
	if ok, _ := limiter.allow("u1"); !ok {
		t.Fatal("request should be allowed after refill")
	}
}

func TestHandleChatRateLimitsPerUser(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{Content: "Done.", FinishReason: "stop"}}}
	limiter := newChatLimiter(1)
	now := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	limiter.now = func() time.Time { return now }
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		limiter:  limiter,
	}
	handler := func(userID string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
			`{"messages":[{"role":"user","parts":[{"type":"text","text":"hi"}]}]}`,
		))
		req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: userID, OrgID: "o1"}))
		rec := httptest.NewRecorder()
		srv.handleChat(rec, req)
		return rec
	}

	if rec := handler("u1"); rec.Code != http.StatusOK {
		t.Fatalf("first request status = %d, body = %s", rec.Code, rec.Body.String())
	}
	rec := handler("u1")
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("second request status = %d, want 429", rec.Code)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatal("429 response missing Retry-After")
	}
	if rec := handler("u2"); rec.Code != http.StatusOK {
		t.Fatalf("other user status = %d, want 200", rec.Code)
	}
}

func TestHandleChatConcurrencyLimit(t *testing.T) {
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		slots: make(chan struct{}, 1),
	}
	srv.slots <- struct{}{}

	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"hi"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", rec.Code)
	}
}

func TestHandleChatBodyAndMessageLimits(t *testing.T) {
	base := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
	}
	principal := &auth.Principal{UserID: "u1", OrgID: "o1"}

	t.Run("body", func(t *testing.T) {
		srv := *base
		srv.maxBodyBytes = 16
		req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
			`{"messages":[{"role":"user","parts":[{"type":"text","text":"this body is larger than sixteen bytes"}]}]}`,
		))
		req = req.WithContext(auth.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		srv.handleChat(rec, req)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("status = %d, want 413; body = %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("messages", func(t *testing.T) {
		srv := *base
		srv.maxMessages = 2
		req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
			`{"messages":[
				{"role":"user","parts":[{"type":"text","text":"one"}]},
				{"role":"user","parts":[{"type":"text","text":"two"}]},
				{"role":"user","parts":[{"type":"text","text":"three"}]}
			]}`,
		))
		req = req.WithContext(auth.WithPrincipal(req.Context(), principal))
		rec := httptest.NewRecorder()
		srv.handleChat(rec, req)
		if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "too many messages") {
			t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
		}
	})
}
