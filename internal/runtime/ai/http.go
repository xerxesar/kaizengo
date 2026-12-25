package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/shell"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

const (
	uiMessageStreamHeader = "x-vercel-ai-ui-message-stream"
	maxRequestBodyBytes   = 40 << 20
)

type shellRunner func(ctx context.Context, line string) shell.Result

// Server serves the assistant HTTP endpoints.
type Server struct {
	host     *module.Host
	cfg      func() Config
	provider completer
	runShell shellRunner
	// buildContext overrides automatic runtime context generation (tests).
	buildContext func(context.Context, *pageContext) string
}

// NewServer builds a server wired to the host's live GraphQL schema via the
// runtime shell and to the configured OpenAI-compatible provider.
func NewServer(host *module.Host) *Server {
	s := &Server{
		host:     host,
		cfg:      LoadConfig,
		provider: newOpenAICompleter(),
	}
	s.runShell = func(ctx context.Context, line string) shell.Result {
		return shell.Run(ctx, shell.SchemaExecutor{Host: host}, line)
	}
	return s
}

// MountHTTP registers the assistant streaming route. Sessions and AI settings
// are spec-driven GraphQL surfaces (apps/ai, apps/settings); only the SSE chat
// stream needs HTTP because GraphQL has no streaming transport here.
func MountHTTP(host *module.Host) {
	s := NewServer(host)
	host.Router.Group(func(r chi.Router) {
		r.Use(auth.RequireAuth)
		r.Post("/api/ai/chat", s.handleChat)
	})
}

func (s *Server) handleChat(w http.ResponseWriter, r *http.Request) {
	cfg := s.cfg()
	if !cfg.Configured() {
		writeJSONError(w, http.StatusServiceUnavailable, cfg.MissingReason())
		return
	}
	principal, ok := auth.PrincipalFrom(r.Context())
	if !ok {
		writeJSONError(w, http.StatusUnauthorized, "authentication required")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
	var req chatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if len(req.Messages) == 0 {
		writeJSONError(w, http.StatusBadRequest, "messages is required")
		return
	}
	if _, err := convertUIMessages(req.Messages); err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}

	pending := collectPendingApprovals(req.Messages)
	resumingApproval := len(pending) > 0
	if sessionID := strings.TrimSpace(req.ID); sessionID != "" {
		if !strings.HasPrefix(sessionID, "ses_") {
			sessionID = "ses_" + sessionID
		}
		cfg.SessionID = sessionID
	}

	ctx := withPlacement(r)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream; charset=utf-8")
	h.Set("Cache-Control", "no-cache, no-transform")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	h.Set(uiMessageStreamHeader, "v1")
	w.WriteHeader(http.StatusOK)

	sse := newSSEWriter(w)
	if resumingApproval {
		// Keep the existing assistant message so tool results update the call
		// that requested approval instead of appending a new message.
		sse.send(map[string]any{"type": "start"})
	} else {
		messageID := "msg_" + strings.ReplaceAll(uuid.NewString(), "-", "")
		sse.send(map[string]any{"type": "start", "messageId": messageID})
	}

	resolved := map[string]toolResolution{}
	if resumingApproval {
		s.resumeApprovedTools(ctx, sse, pending, resolved)
	}

	history, err := convertUIMessagesWithResolved(req.Messages, resolved)
	if err != nil {
		sse.send(map[string]any{"type": "error", "errorText": err.Error()})
		sse.send(map[string]any{"type": "finish", "finishReason": "error"})
		sse.done()
		return
	}

	runtimeContext := s.liveContext(ctx, req.PageContext)
	messages := make([]roleMessage, 0, len(history)+1)
	messages = append(messages, roleMessage{
		Role:    "system",
		Content: buildSystemPrompt(principal.Email, principal.Name, req, runtimeContext),
	})
	messages = append(messages, history...)

	tools := platformShellTools()
	steps := cfg.MaxSteps
	finished := false
	for step := 0; step < steps; step++ {
		if ctx.Err() != nil || sse.err != nil {
			break
		}
		sse.send(map[string]any{"type": "start-step"})
		textID := fmt.Sprintf("text_%d", step)
		textOpen := false
		turn, streamErr := s.provider.Stream(ctx, cfg, messages, tools, streamCallbacks{
			OnText: func(delta string) {
				if !textOpen {
					textOpen = true
					sse.send(map[string]any{"type": "text-start", "id": textID})
				}
				sse.send(map[string]any{"type": "text-delta", "id": textID, "delta": delta})
			},
		})
		if textOpen {
			sse.send(map[string]any{"type": "text-end", "id": textID})
		}
		if streamErr != nil {
			if errors.Is(ctx.Err(), context.Canceled) || sse.err != nil {
				return
			}
			sse.send(map[string]any{"type": "error", "errorText": streamErr.Error()})
			sse.send(map[string]any{"type": "finish", "finishReason": "error"})
			finished = true
			break
		}

		if len(turn.ToolCalls) == 0 {
			sse.send(map[string]any{"type": "finish-step"})
			sse.send(map[string]any{"type": "finish", "finishReason": mapFinishReason(turn.FinishReason)})
			finished = true
			break
		}

		assistant := roleMessage{Role: "assistant"}
		if turn.Content != "" {
			assistant.Content = turn.Content
		}
		assistant.ToolCalls = make([]toolCall, 0, len(turn.ToolCalls))
		toolResults := make([]roleMessage, 0, len(turn.ToolCalls))
		approvalRequested := false
		for _, call := range turn.ToolCalls {
			if ctx.Err() != nil || sse.err != nil {
				break
			}
			callID := call.ID
			if callID == "" {
				callID = "call_" + strings.ReplaceAll(uuid.NewString(), "-", "")
			}
			name := call.Function.Name
			argsRaw := strings.TrimSpace(call.Function.Arguments)
			if argsRaw == "" {
				argsRaw = "{}"
			}
			assistant.ToolCalls = append(assistant.ToolCalls, toolCall{
				ID:   callID,
				Type: "function",
				Function: toolFunction{
					Name:      name,
					Arguments: argsRaw,
				},
			})

			input := parseToolInput(argsRaw)
			sse.send(map[string]any{"type": "tool-input-start", "toolCallId": callID, "toolName": name})
			sse.send(map[string]any{"type": "tool-input-delta", "toolCallId": callID, "inputTextDelta": argsRaw})
			sse.send(map[string]any{"type": "tool-input-available", "toolCallId": callID, "toolName": name, "input": input})

			if toolNeedsApproval(name, input) {
				approvalID := "appr_" + strings.ReplaceAll(uuid.NewString(), "-", "")
				sse.send(map[string]any{
					"type":       "tool-approval-request",
					"approvalId": approvalID,
					"toolCallId": callID,
				})
				approvalRequested = true
				continue
			}

			output := s.execTool(ctx, name, input)
			sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
			b, _ := json.Marshal(output)
			toolResults = append(toolResults, roleMessage{
				Role:       "tool",
				ToolCallID: callID,
				Content:    truncateText(string(b), maxToolMessageChars),
			})
		}
		sse.send(map[string]any{"type": "finish-step"})
		if approvalRequested {
			sse.send(map[string]any{"type": "finish", "finishReason": mapFinishReason(turn.FinishReason)})
			finished = true
			break
		}

		messages = append(messages, assistant)
		messages = append(messages, toolResults...)

		if step == steps-1 {
			sse.send(map[string]any{"type": "finish", "finishReason": "length"})
			finished = true
		}
	}
	if !finished && sse.err == nil && ctx.Err() == nil {
		sse.send(map[string]any{"type": "finish", "finishReason": "stop"})
	}
	sse.done()
}

func (s *Server) resumeApprovedTools(ctx context.Context, sse *sseWriter, pending []pendingApproval, resolved map[string]toolResolution) {
	for _, approval := range pending {
		if ctx.Err() != nil || sse.err != nil {
			return
		}

		if !approval.approved {
			output := deniedToolOutput("")
			resolved[approval.toolCallID] = toolResolution{Output: output, Denied: true}
			sse.send(map[string]any{"type": "tool-output-denied", "toolCallId": approval.toolCallID})
			continue
		}

		output := s.execTool(ctx, approval.toolName, approval.input)
		resolved[approval.toolCallID] = toolResolution{Output: output}
		sse.send(map[string]any{
			"type":       "tool-output-available",
			"toolCallId": approval.toolCallID,
			"output":     output,
		})
	}
}

type toolOutput struct {
	OK      bool                    `json:"ok"`
	Output  string                  `json:"output,omitempty"`
	Data    any                     `json:"data,omitempty"`
	Error   string                  `json:"error,omitempty"`
	Changed bool                    `json:"changed,omitempty"`
	Results []platformCommandResult `json:"results,omitempty"`
}

func (s *Server) liveContext(ctx context.Context, pc *pageContext) string {
	if s.buildContext != nil {
		return s.buildContext(ctx, pc)
	}
	return buildRuntimeContext(ctx, s.host, pc)
}

func (s *Server) execTool(ctx context.Context, name string, input map[string]any) toolOutput {
	if name != toolPlatformShell {
		msg := "unknown tool " + name
		return toolOutput{OK: false, Output: msg, Error: msg}
	}
	lines, err := platformCommandLines(input)
	if err != nil {
		msg := err.Error()
		return toolOutput{OK: false, Output: msg, Error: msg}
	}
	return s.execPlatformCommands(ctx, lines)
}

// hasShellAction keeps browser action payloads (download/open) available to the
// web client even when the attached data exceeds the model-context data budget.
func hasShellAction(data any) bool {
	m, ok := data.(map[string]any)
	if !ok {
		return false
	}
	if m["action"] != nil {
		return true
	}
	_, ok = m["actions"]
	return ok
}

func mapFinishReason(reason string) string {
	switch strings.TrimSpace(reason) {
	case "stop":
		return "stop"
	case "length":
		return "length"
	case "content_filter":
		return "content-filter"
	case "tool_calls", "function_call":
		return "tool-calls"
	case "":
		return "stop"
	default:
		return "other"
	}
}

func withPlacement(r *http.Request) context.Context {
	ctx := r.Context()
	if strings.TrimSpace(r.Header.Get("X-Kaizengo-Placement-Ignore")) == "1" {
		return ctx
	}
	placement := auth.Placement{
		CompanyID: strings.TrimSpace(r.Header.Get("X-Kaizengo-Company-Id")),
		ProjectID: strings.TrimSpace(r.Header.Get("X-Kaizengo-Project-Id")),
		SiteID:    strings.TrimSpace(r.Header.Get("X-Kaizengo-Site-Id")),
	}
	if placement.CompanyID == "" && placement.ProjectID == "" && placement.SiteID == "" {
		return ctx
	}
	return auth.WithPlacement(ctx, placement)
}

type sseWriter struct {
	w       io.Writer
	flusher http.Flusher
	err     error
}

func newSSEWriter(w http.ResponseWriter) *sseWriter {
	flusher, _ := w.(http.Flusher)
	return &sseWriter{w: w, flusher: flusher}
}

func (s *sseWriter) send(v any) bool {
	if s.err != nil {
		return false
	}
	b, err := json.Marshal(v)
	if err != nil {
		s.err = err
		return false
	}
	if _, err := fmt.Fprintf(s.w, "data: %s\n\n", b); err != nil {
		s.err = err
		return false
	}
	if s.flusher != nil {
		s.flusher.Flush()
	}
	return true
}

func (s *sseWriter) done() {
	if s.err != nil {
		return
	}
	if _, err := io.WriteString(s.w, "data: [DONE]\n\n"); err != nil {
		s.err = err
		return
	}
	if s.flusher != nil {
		s.flusher.Flush()
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeJSONError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
