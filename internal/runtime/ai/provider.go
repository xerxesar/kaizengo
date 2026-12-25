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
	"strings"
	"time"

	"github.com/google/uuid"
)

// roleMessage is one OpenAI Chat Completions message.
type roleMessage struct {
	Role       string     `json:"role"`
	Content    any        `json:"content,omitempty"`
	ToolCalls  []toolCall `json:"tool_calls,omitempty"`
	ToolCallID string     `json:"tool_call_id,omitempty"`
	Name       string     `json:"name,omitempty"`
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

// streamCallbacks receives text deltas while the provider streams a turn.
type streamCallbacks struct {
	OnText func(delta string)
}

// assistantTurn is the result of one model request.
type assistantTurn struct {
	Content      string
	ToolCalls    []toolCall
	FinishReason string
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
	Model      string        `json:"model"`
	Messages   []roleMessage `json:"messages"`
	Tools      []toolDef     `json:"tools,omitempty"`
	ToolChoice string        `json:"tool_choice,omitempty"`
	Stream     bool          `json:"stream"`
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
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

func (o *openAICompleter) Stream(
	ctx context.Context,
	cfg Config,
	messages []roleMessage,
	tools []toolDef,
	cb streamCallbacks,
) (assistantTurn, error) {
	payload := openAIStreamRequest{
		Model:    cfg.Model,
		Messages: messages,
		Tools:    tools,
		Stream:   true,
	}
	if len(tools) > 0 {
		payload.ToolChoice = "auto"
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return assistantTurn{}, fmt.Errorf("encode model request: %w", err)
	}

	url := strings.TrimRight(cfg.BaseURL, "/") + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return assistantTurn{}, fmt.Errorf("build model request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	if cfg.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+cfg.APIKey)
	}
	if cfg.EffectiveProvider() == ProviderOpenRouter {
		req.Header.Set("X-Title", "KaizenGo")
		if referer := strings.TrimSpace(cfg.Referer); referer != "" {
			req.Header.Set("HTTP-Referer", referer)
		}
	}
	if cfg.EffectiveProvider() == ProviderOpenCodeGo {
		sessionID := strings.TrimSpace(cfg.SessionID)
		if sessionID == "" {
			sessionID = "ses_" + strings.ReplaceAll(uuid.NewString(), "-", "")
		}
		req.Header.Set("x-opencode-session", sessionID)
		req.Header.Set("x-opencode-client", "kaizengo")
		req.Header.Set("User-Agent", "KaizenGo/1.0")
	}

	resp, err := o.client.Do(req)
	if err != nil {
		return assistantTurn{}, fmt.Errorf("model request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<10))
		msg := strings.TrimSpace(string(raw))
		if len(msg) > 600 {
			msg = msg[:600] + "…"
		}
		if msg == "" {
			msg = http.StatusText(resp.StatusCode)
		}
		return assistantTurn{}, fmt.Errorf("model provider returned HTTP %d: %s", resp.StatusCode, msg)
	}

	var turn assistantTurn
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
		line = strings.TrimRight(line, "\r\n")
		if strings.HasPrefix(line, "data:") {
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "[DONE]" {
				break
			}
			if data != "" {
				var chunk openAIStreamChunk
				if err := json.Unmarshal([]byte(data), &chunk); err != nil {
					return turn, fmt.Errorf("decode provider stream: %w", err)
				}
				if chunk.Error != nil && chunk.Error.Message != "" {
					return turn, errors.New(chunk.Error.Message)
				}
				if len(chunk.Choices) > 0 {
					choice := chunk.Choices[0]
					if choice.Delta.Content != "" {
						turn.Content += choice.Delta.Content
						if cb.OnText != nil {
							cb.OnText(choice.Delta.Content)
						}
					}
					for _, tc := range choice.Delta.ToolCalls {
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
			return turn, fmt.Errorf("read provider stream: %w", readErr)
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
	return turn, nil
}
