package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
)

const (
	defaultStreamIdleTimeout = 90 * time.Second
	maxProviderAttempts      = 3
	providerRetryBaseDelay   = 500 * time.Millisecond
	streamErrorBodyLimit     = 8 << 10
)

// roleMessage is one OpenAI Chat Completions message.
type roleMessage struct {
	Role             string     `json:"role"`
	Content          any        `json:"content,omitempty"`
	ReasoningContent string     `json:"reasoning_content,omitempty"`
	ToolCalls        []toolCall `json:"tool_calls,omitempty"`
	ToolCallID       string     `json:"tool_call_id,omitempty"`
	Name             string     `json:"name,omitempty"`
}

type toolCall struct {
	ID       string       `json:"id"`
	Type     string       `json:"type"`
	Function toolFunction `json:"function"`
}

type toolFunction struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type toolDef struct {
	Type     string          `json:"type"`
	Function toolFunctionDef `json:"function"`
}

type toolFunctionDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

type streamUsage struct {
	PromptTokens     int
	CompletionTokens int
	TotalTokens      int
	ReasoningTokens  int
	CachedTokens     int
}

func (u streamUsage) add(other streamUsage) streamUsage {
	return streamUsage{
		PromptTokens:     u.PromptTokens + other.PromptTokens,
		CompletionTokens: u.CompletionTokens + other.CompletionTokens,
		TotalTokens:      u.TotalTokens + other.TotalTokens,
		ReasoningTokens:  u.ReasoningTokens + other.ReasoningTokens,
		CachedTokens:     u.CachedTokens + other.CachedTokens,
	}
}

func (u streamUsage) metadata() map[string]any {
	usage := map[string]any{}
	if u.PromptTokens > 0 {
		usage["inputTokens"] = u.PromptTokens
	}
	if u.CompletionTokens > 0 {
		usage["outputTokens"] = u.CompletionTokens
	}
	if u.TotalTokens > 0 {
		usage["totalTokens"] = u.TotalTokens
	}
	if u.ReasoningTokens > 0 {
		usage["reasoningTokens"] = u.ReasoningTokens
	}
	if u.CachedTokens > 0 {
		usage["cachedInputTokens"] = u.CachedTokens
	}
	return usage
}

// streamCallbacks receives deltas while the provider streams a turn.
type streamCallbacks struct {
	OnText      func(delta string)
	OnReasoning func(delta string)
}

// assistantTurn is the result of one model request.
type assistantTurn struct {
	Content      string
	Reasoning    string
	ToolCalls    []toolCall
	FinishReason string
	Usage        streamUsage
}

// completer streams one assistant turn from a model provider.
type completer interface {
	Stream(ctx context.Context, cfg Config, messages []roleMessage, tools []toolDef, cb streamCallbacks) (assistantTurn, error)
}

type openAICompleter struct {
	client *http.Client
}

var providerHTTPClient = &http.Client{
	Transport: &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 120 * time.Second,
		IdleConnTimeout:       90 * time.Second,
	},
}

func newOpenAICompleter() *openAICompleter {
	return &openAICompleter{client: providerHTTPClient}
}

type openAIStreamRequest struct {
	Model         string              `json:"model"`
	Messages      []roleMessage       `json:"messages"`
	Tools         []toolDef           `json:"tools,omitempty"`
	ToolChoice    string              `json:"tool_choice,omitempty"`
	Stream        bool                `json:"stream"`
	StreamOptions *openAIStreamOption `json:"stream_options,omitempty"`
}

type openAIStreamOption struct {
	IncludeUsage bool `json:"include_usage"`
}

type openAIStreamChunk struct {
	Choices []struct {
		Delta struct {
			Content          string `json:"content"`
			ReasoningContent string `json:"reasoning_content"`
			ToolCalls        []struct {
				Index    int    `json:"index"`
				ID       string `json:"id"`
				Type     string `json:"type"`
				Function struct {
					Name      string `json:"name"`
					Arguments string `json:"arguments"`
				} `json:"function"`
			} `json:"tool_calls"`
		} `json:"delta"`
		FinishReason string `json:"finish_reason"`
	} `json:"choices"`
	Usage *openAIUsage `json:"usage,omitempty"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type openAIUsage struct {
	PromptTokens            int                           `json:"prompt_tokens"`
	CompletionTokens        int                           `json:"completion_tokens"`
	TotalTokens             int                           `json:"total_tokens"`
	PromptTokensDetails     *openAITokenDetails           `json:"prompt_tokens_details"`
	CompletionTokensDetails *openAICompletionTokenDetails `json:"completion_tokens_details"`
}

type openAITokenDetails struct {
	CachedTokens int `json:"cached_tokens"`
}

type openAICompletionTokenDetails struct {
	ReasoningTokens int `json:"reasoning_tokens"`
}

type providerHTTPError struct {
	Status  int
	Message string
}

func (e *providerHTTPError) Error() string {
	return fmt.Sprintf("model provider returned HTTP %d: %s", e.Status, e.Message)
}

func isRetryableHTTPStatus(status int) bool {
	return status == http.StatusRequestTimeout ||
		status == http.StatusConflict ||
		status == http.StatusTooManyRequests ||
		status >= 500
}

func (o *openAICompleter) Stream(
	ctx context.Context,
	cfg Config,
	messages []roleMessage,
	tools []toolDef,
	cb streamCallbacks,
) (assistantTurn, error) {
	var lastErr error
	attempts := maxProviderAttempts
	for attempt := 0; attempt < attempts; attempt++ {
		if attempt > 0 {
			delay := providerRetryBaseDelay * time.Duration(1<<(attempt-1))
			if err := waitRetry(ctx, delay); err != nil {
				return assistantTurn{}, err
			}
		}

		turn, emitted, retryable, err := o.streamOnce(ctx, cfg, messages, tools, cb)
		if err == nil {
			return turn, nil
		}
		lastErr = err
		if !retryable || emitted || ctx.Err() != nil {
			return assistantTurn{}, err
		}
	}
	return assistantTurn{}, lastErr
}

func (o *openAICompleter) streamOnce(
	ctx context.Context,
	cfg Config,
	messages []roleMessage,
	tools []toolDef,
	cb streamCallbacks,
) (assistantTurn, bool, bool, error) {
	provider := cfg.EffectiveProvider()
	payload := openAIStreamRequest{
		Model:    cfg.Model,
		Messages: messages,
		Tools:    tools,
		Stream:   true,
	}
	if len(tools) > 0 {
		payload.ToolChoice = "auto"
	}
	if provider == ProviderOpenAI || provider == ProviderOpenRouter || provider == ProviderOpenCodeGo {
		payload.StreamOptions = &openAIStreamOption{IncludeUsage: true}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return assistantTurn{}, false, false, fmt.Errorf("encode model request: %w", err)
	}

	streamCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	url := strings.TrimRight(cfg.BaseURL, "/") + "/chat/completions"
	req, err := http.NewRequestWithContext(streamCtx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return assistantTurn{}, false, false, fmt.Errorf("build model request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	applyProviderHeaders(req, cfg)

	resp, err := o.client.Do(req)
	if err != nil {
		return assistantTurn{}, false, ctx.Err() == nil, fmt.Errorf("model request failed: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, streamErrorBodyLimit))
		resp.Body.Close()
		msg := strings.TrimSpace(string(raw))
		if len(msg) > 600 {
			msg = msg[:600] + "…"
		}
		if msg == "" {
			msg = http.StatusText(resp.StatusCode)
		}
		statusErr := &providerHTTPError{Status: resp.StatusCode, Message: msg}
		return assistantTurn{}, false, isRetryableHTTPStatus(resp.StatusCode), statusErr
	}
	defer resp.Body.Close()

	idleTimeout := cfg.StreamIdleTimeout
	if idleTimeout <= 0 {
		idleTimeout = defaultStreamIdleTimeout
	}
	var idleExpired atomic.Bool
	idleTimer := time.AfterFunc(idleTimeout, func() {
		idleExpired.Store(true)
		cancel()
	})
	defer idleTimer.Stop()

	var turn assistantTurn
	emitted := false
	type partialCall struct {
		id   string
		name string
		args strings.Builder
	}
	calls := map[int]*partialCall{}
	var callOrder []int

	reader := bufio.NewReaderSize(resp.Body, 64<<10)
	for {
		line, readErr := reader.ReadString('\n')
		if line != "" {
			idleTimer.Reset(idleTimeout)
		}
		line = strings.TrimRight(line, "\r\n")
		if strings.HasPrefix(line, "data:") {
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "[DONE]" {
				break
			}
			if data != "" {
				var chunk openAIStreamChunk
				if err := json.Unmarshal([]byte(data), &chunk); err != nil {
					return turn, emitted, !emitted, fmt.Errorf("decode provider stream: %w", err)
				}
				if chunk.Error != nil && chunk.Error.Message != "" {
					return turn, emitted, false, errors.New(chunk.Error.Message)
				}
				if chunk.Usage != nil {
					turn.Usage = usageFromOpenAI(chunk.Usage)
				}
				if len(chunk.Choices) > 0 {
					choice := chunk.Choices[0]
					if reasoning := choice.Delta.ReasoningContent; reasoning != "" {
						turn.Reasoning += reasoning
						emitted = true
						if cb.OnReasoning != nil {
							cb.OnReasoning(reasoning)
						}
					}
					if choice.Delta.Content != "" {
						turn.Content += choice.Delta.Content
						emitted = true
						if cb.OnText != nil {
							cb.OnText(choice.Delta.Content)
						}
					}
					for _, tc := range choice.Delta.ToolCalls {
						emitted = true
						call, ok := calls[tc.Index]
						if !ok {
							call = &partialCall{}
							calls[tc.Index] = call
							callOrder = append(callOrder, tc.Index)
						}
						if tc.ID != "" {
							call.id = tc.ID
						}
						if tc.Function.Name != "" {
							call.name += tc.Function.Name
						}
						if tc.Function.Arguments != "" {
							call.args.WriteString(tc.Function.Arguments)
						}
					}
					if choice.FinishReason != "" {
						turn.FinishReason = choice.FinishReason
					}
				}
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			if idleExpired.Load() {
				return turn, emitted, false, fmt.Errorf("provider stream idle timeout after %s", idleTimeout)
			}
			if ctx.Err() != nil {
				return turn, emitted, false, ctx.Err()
			}
			return turn, emitted, !emitted, fmt.Errorf("read provider stream: %w", readErr)
		}
	}

	for _, index := range callOrder {
		call := calls[index]
		id := call.id
		if id == "" {
			id = fmt.Sprintf("call_%d", index)
		}
		name := call.name
		if name == "" {
			continue
		}
		args := call.args.String()
		if strings.TrimSpace(args) == "" {
			args = "{}"
		}
		turn.ToolCalls = append(turn.ToolCalls, toolCall{
			ID:   id,
			Type: "function",
			Function: toolFunction{
				Name:      name,
				Arguments: args,
			},
		})
	}
	return turn, emitted, false, nil
}

func usageFromOpenAI(usage *openAIUsage) streamUsage {
	out := streamUsage{
		PromptTokens:     usage.PromptTokens,
		CompletionTokens: usage.CompletionTokens,
		TotalTokens:      usage.TotalTokens,
	}
	if usage.PromptTokensDetails != nil {
		out.CachedTokens = usage.PromptTokensDetails.CachedTokens
	}
	if usage.CompletionTokensDetails != nil {
		out.ReasoningTokens = usage.CompletionTokensDetails.ReasoningTokens
	}
	if out.TotalTokens == 0 {
		out.TotalTokens = out.PromptTokens + out.CompletionTokens
	}
	return out
}

func applyProviderHeaders(req *http.Request, cfg Config) {
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	}
	provider := cfg.EffectiveProvider()
	if provider == ProviderOpenRouter {
		req.Header.Set("X-Title", "KaizenGo")
		if referer := strings.TrimSpace(cfg.Referer); referer != "" {
			req.Header.Set("HTTP-Referer", referer)
		}
	}
	if provider == ProviderOpenCodeGo {
		sessionID := strings.TrimSpace(cfg.SessionID)
		if sessionID == "" {
			sessionID = "ses_" + strings.ReplaceAll(uuid.NewString(), "-", "")
		}
		req.Header.Set("x-opencode-session", sessionID)
		req.Header.Set("x-opencode-client", "kaizengo")
		req.Header.Set("User-Agent", "KaizenGo/1.0")
	}
}

// TestConnection checks that the configured provider endpoint responds to a
// models request with the configured credentials and base URL.
func TestConnection(ctx context.Context, cfg Config) error {
	if !cfg.Configured() {
		if reason := cfg.MissingReason(); reason != "" {
			return errors.New(reason)
		}
		return errors.New("AI provider is not configured")
	}

	reqCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	url := strings.TrimRight(cfg.BaseURL, "/") + "/models"
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, url, nil)
	if err != nil {
		return fmt.Errorf("build provider request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	applyProviderHeaders(req, cfg)

	resp, err := providerHTTPClient.Do(req)
	if err != nil {
		return errors.New(friendlyProviderError(fmt.Errorf("model request failed: %w", err)))
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, streamErrorBodyLimit))
		msg := strings.TrimSpace(string(raw))
		if len(msg) > 600 {
			msg = msg[:600] + "…"
		}
		if msg == "" {
			msg = http.StatusText(resp.StatusCode)
		}
		return errors.New(friendlyProviderError(&providerHTTPError{Status: resp.StatusCode, Message: msg}))
	}
	return nil
}

func waitRetry(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func friendlyProviderError(err error) string {
	if err == nil {
		return ""
	}

	raw := err.Error()
	var statusErr *providerHTTPError
	if errors.As(err, &statusErr) {
		switch statusErr.Status {
		case http.StatusUnauthorized, http.StatusForbidden:
			return "AI provider authentication failed. Check the API key in Settings → AI assistant."
		case http.StatusTooManyRequests:
			return "AI provider rate limit reached. Try again shortly."
		case http.StatusNotFound:
			return "AI model or endpoint not found. Check the model and base URL in Settings → AI assistant."
		}
		if statusErr.Status >= 500 {
			return "AI provider is unavailable right now (HTTP " + strconv.Itoa(statusErr.Status) + "). Try again shortly."
		}
	}

	lower := strings.ToLower(raw)
	if strings.Contains(lower, "context length") ||
		strings.Contains(lower, "maximum context") ||
		strings.Contains(lower, "too many tokens") ||
		strings.Contains(lower, "context window") {
		return "The conversation exceeds the model's context window. Start a new chat or shorten the message."
	}
	if strings.Contains(lower, "idle timeout") {
		return "The AI provider stopped responding. Try again."
	}
	if errors.Is(err, context.DeadlineExceeded) || strings.Contains(lower, "timeout") {
		return "AI provider request timed out. Try again."
	}
	return raw
}
