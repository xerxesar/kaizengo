package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/shell"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

const (
	uiMessageStreamHeader   = "x-vercel-ai-ui-message-stream"
	maxRequestBodyBytes     = 40 << 20
	streamKeepaliveInterval = 15 * time.Second
)

type shellRunner func(ctx context.Context, line string) shell.Result

// Server serves the assistant HTTP endpoints.
type Server struct {
	host         *module.Host
	cfg          func() Config
	provider     completer
	runShell     shellRunner
	approvals    *approvalStore
	limiter      *chatLimiter
	slots        chan struct{}
	maxBodyBytes int64
	maxMessages  int
	// buildContext overrides automatic runtime context generation (tests).
	buildContext func(context.Context, *pageContext) string
}

// NewServer builds a server wired to the host's live GraphQL schema via the
// runtime shell and to the configured OpenAI-compatible provider.
func NewServer(host *module.Host) *Server {
	limits := loadChatLimits()
	s := &Server{
		host:         host,
		cfg:          LoadConfig,
		provider:     newOpenAICompleter(),
		approvals:    newApprovalStore(),
		limiter:      newChatLimiter(limits.rateLimitPerMinute),
		slots:        makeChatSlots(limits.maxConcurrent),
		maxBodyBytes: int64(limits.maxRequestBodyMB) << 20,
		maxMessages:  limits.maxRequestMessages,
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

	if s.limiter != nil {
		if allowed, retryAfter := s.limiter.allow(principal.UserID); !allowed {
			w.Header().Set("Retry-After", strconv.Itoa(retryAfterSeconds(retryAfter)))
			writeJSONError(w, http.StatusTooManyRequests, "AI request rate limit exceeded; try again shortly")
			return
		}
	}
	if s.slots != nil {
		select {
		case s.slots <- struct{}{}:
			defer func() { <-s.slots }()
		default:
			w.Header().Set("Retry-After", "1")
			writeJSONError(w, http.StatusTooManyRequests, "too many concurrent AI requests; try again shortly")
			return
		}
	}

	bodyLimit := s.maxBodyBytes
	if bodyLimit <= 0 {
		bodyLimit = maxRequestBodyBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, bodyLimit)
	var req chatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeJSONError(w, http.StatusRequestEntityTooLarge, "request body too large")
			return
		}
		writeJSONError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}
	if len(req.Messages) == 0 {
		writeJSONError(w, http.StatusBadRequest, "messages is required")
		return
	}
	maxMessages := s.maxMessages
	if maxMessages <= 0 {
		maxMessages = defaultMaxRequestMessages
	}
	if len(req.Messages) > maxMessages {
		writeJSONError(w, http.StatusBadRequest, fmt.Sprintf("too many messages in history (max %d)", maxMessages))
		return
	}
	if _, err := convertUIMessages(req.Messages); err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}

	pending := collectPendingApprovals(req.Messages)
	resumingApproval := len(pending) > 0
	sessionID := strings.TrimSpace(req.ID)
	if sessionID != "" {
		if !strings.HasPrefix(sessionID, "ses_") {
			sessionID = "ses_" + sessionID
		}
		cfg.SessionID = sessionID
	}

	ctx := context.WithValue(withPlacement(r), toolBudgetKey{}, &requestToolBudget{})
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
		s.resumeApprovedTools(ctx, sse, sessionID, pending, resolved)
	}

	history, err := convertUIMessagesWithResolved(req.Messages, resolved)
	if err != nil {
		sse.send(map[string]any{"type": "error", "errorText": err.Error()})
		sse.send(map[string]any{"type": "finish", "finishReason": "error"})
		sse.done()
		return
	}

	runtimeContext := s.liveContext(ctx, req.PageContext, recentUserContextText(history))
	messages := make([]roleMessage, 0, len(history)+1)
	messages = append(messages, roleMessage{
		Role:    "system",
		Content: buildSystemPrompt(principal.Email, principal.Name, req, runtimeContext),
	})
	messages = append(messages, history...)

	tools := assistantTools()
	steps := cfg.MaxSteps
	contextBudget := cfg.ContextTokens
	if contextBudget <= 0 {
		contextBudget = defaultContextTokens
	}
	finished := false
	totalUsage := streamUsage{}
	seenReadOnlyCalls := map[string]int{}
	seenMutatingCalls := map[string]bool{}
	readGeneration := 0
	isPlanMode := planMode(req)
	for step := 0; step < steps; step++ {
		if ctx.Err() != nil || sse.failed() {
			break
		}
		var compacted compactionStats
		messages, compacted = compactMessages(messages, contextBudget)
		sse.send(map[string]any{"type": "start-step"})
		textID := fmt.Sprintf("text_%d", step)
		reasoningID := fmt.Sprintf("reasoning_%d", step)
		textOpen := false
		reasoningOpen := false
		closeReasoning := func() {
			if reasoningOpen {
				reasoningOpen = false
				sse.send(map[string]any{"type": "reasoning-end", "id": reasoningID})
			}
		}
		closeText := func() {
			if textOpen {
				textOpen = false
				sse.send(map[string]any{"type": "text-end", "id": textID})
			}
		}
		stopKeepalive := sse.startKeepalive(streamKeepaliveInterval)
		turn, streamErr := s.provider.Stream(ctx, cfg, messages, tools, streamCallbacks{
			OnReasoning: func(delta string) {
				if !reasoningOpen {
					reasoningOpen = true
					sse.send(map[string]any{"type": "reasoning-start", "id": reasoningID})
				}
				sse.send(map[string]any{"type": "reasoning-delta", "id": reasoningID, "delta": delta})
			},
			OnText: func(delta string) {
				closeReasoning()
				if !textOpen {
					textOpen = true
					sse.send(map[string]any{"type": "text-start", "id": textID})
				}
				sse.send(map[string]any{"type": "text-delta", "id": textID, "delta": delta})
			},
		})
		stopKeepalive()
		closeReasoning()
		closeText()
		if streamErr != nil {
			if errors.Is(ctx.Err(), context.Canceled) || sse.failed() {
				return
			}
			sse.send(map[string]any{"type": "error", "errorText": friendlyProviderError(streamErr)})
			sse.send(map[string]any{"type": "finish", "finishReason": "error"})
			finished = true
			break
		}
		if turn.Usage.TotalTokens > 0 || turn.Usage.PromptTokens > 0 || turn.Usage.CompletionTokens > 0 {
			totalUsage = totalUsage.add(turn.Usage)
			sse.send(map[string]any{
				"type":            "message-metadata",
				"messageMetadata": map[string]any{"usage": turn.Usage.metadata()},
			})
		}
		if compacted.OmittedMessages > 0 {
			s.logger().Debug("ai context compacted",
				"sessionId", sessionID,
				"omittedMessages", compacted.OmittedMessages,
				"imagesOmitted", compacted.ImagesOmitted,
				"estimatedTokens", compacted.EstimatedTokens,
			)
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
		if turn.Reasoning != "" {
			assistant.ReasoningContent = turn.Reasoning
		}
		assistant.ToolCalls = make([]toolCall, 0, len(turn.ToolCalls))
		toolResults := make([]roleMessage, 0, len(turn.ToolCalls))
		approvalRequested := false
		askedUser := false
		for _, call := range turn.ToolCalls {
			if ctx.Err() != nil || sse.failed() {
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

			mutatingCall := name == toolMemorySave || toolNeedsApproval(name, input)
			if sig := toolCallSignature(name, argsRaw); sig != "" {
				duplicate := false
				if mutatingCall {
					duplicate = seenMutatingCalls[sig]
					if !duplicate {
						seenMutatingCalls[sig] = true
					}
				} else {
					if generation, ok := seenReadOnlyCalls[sig]; ok && generation == readGeneration {
						duplicate = true
					} else {
						seenReadOnlyCalls[sig] = readGeneration
					}
				}
				if duplicate {
					output := toolError("This exact tool call already ran with the same data; do not repeat it. Use the previous result, change the query, or answer with what you have.")
					s.auditToolExecution(ctx, sessionID, name, argsRaw, "duplicate", output, 0)
					sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
					encoded, _ := json.Marshal(output)
					toolResults = append(toolResults, roleMessage{
						Role:       "tool",
						ToolCallID: callID,
						Content:    truncateText(string(encoded), maxToolMessageChars),
					})
					continue
				}
			}

			if name == toolAskUser {
				args := parseAskUserArgs(input)
				if args.Question == "" {
					output := toolError("ask_user requires a non-empty `question`")
					s.auditToolExecution(ctx, sessionID, name, argsRaw, "invalid", output, 0)
					sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
					encoded, _ := json.Marshal(output)
					toolResults = append(toolResults, roleMessage{
						Role:       "tool",
						ToolCallID: callID,
						Content:    truncateText(string(encoded), maxToolMessageChars),
					})
					continue
				}
				data := map[string]any{
					"awaiting_user": true,
					"question":      args.Question,
					"header":        args.Header,
					"options":       args.Options,
					"allow_custom":  args.AllowCustom,
				}
				if len(args.Options) == 0 {
					data["options"] = []string{}
				}
				output := toolOutput{
					OK:     true,
					Output: "Question shown to the user; waiting for their answer.",
					Data:   data,
				}
				s.auditToolExecution(ctx, sessionID, name, argsRaw, "asked_user", output, 0)
				sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
				askedUser = true
				break
			}

			if isPlanMode && mutatingCall {
				output := toolError("Plan mode is read-only; this state-changing action was not executed. Include it in your proposed plan and ask the user to switch to Action mode and confirm.")
				s.auditToolExecution(ctx, sessionID, name, argsRaw, "plan_blocked", output, 0)
				sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
				encoded, _ := json.Marshal(output)
				toolResults = append(toolResults, roleMessage{
					Role:       "tool",
					ToolCallID: callID,
					Content:    truncateText(string(encoded), maxToolMessageChars),
				})
				continue
			}

			if toolNeedsApproval(name, input) {
				approvalID := "appr_" + strings.ReplaceAll(uuid.NewString(), "-", "")
				s.approvals.issue(principal, approvalID, callID, name, input)
				s.auditApprovalRequest(ctx, sessionID, approvalID, callID, name, argsRaw)
				sse.send(map[string]any{
					"type":       "tool-approval-request",
					"approvalId": approvalID,
					"toolCallId": callID,
				})
				approvalRequested = true
				continue
			}

			started := time.Now()
			output := s.execTool(ctx, name, input)
			if output.Changed {
				readGeneration++
			}
			s.auditToolExecution(ctx, sessionID, name, argsRaw, "auto", output, time.Since(started))
			sse.send(map[string]any{"type": "tool-output-available", "toolCallId": callID, "output": output})
			b, _ := json.Marshal(output)
			toolResults = append(toolResults, roleMessage{
				Role:       "tool",
				ToolCallID: callID,
				Content:    truncateText(string(b), maxToolMessageChars),
			})
		}
		sse.send(map[string]any{"type": "finish-step"})
		if askedUser {
			sse.send(map[string]any{"type": "finish", "finishReason": "stop"})
			finished = true
			break
		}
		if approvalRequested {
			sse.send(map[string]any{"type": "finish", "finishReason": mapFinishReason(turn.FinishReason)})
			finished = true
			break
		}

		messages = append(messages, assistant)
		messages = append(messages, toolResults...)
	}
	if !finished && !sse.failed() && ctx.Err() == nil {
		usage, err := s.finalizeAnswer(ctx, sse, cfg, messages, steps)
		if err != nil {
			if errors.Is(ctx.Err(), context.Canceled) || sse.failed() {
				return
			}
			sse.send(map[string]any{"type": "error", "errorText": friendlyProviderError(err)})
			sse.send(map[string]any{"type": "finish", "finishReason": "error"})
		} else {
			totalUsage = totalUsage.add(usage)
			sse.send(map[string]any{"type": "finish", "finishReason": "stop"})
		}
		finished = true
	}
	if totalUsage.TotalTokens > 0 || totalUsage.PromptTokens > 0 || totalUsage.CompletionTokens > 0 {
		s.auditChatUsage(ctx, sessionID, cfg.Model, steps, totalUsage)
	}
	sse.done()
}

func toolCallSignature(name, argsRaw string) string {
	if strings.TrimSpace(name) == "" {
		return ""
	}
	return name + "\x00" + strings.TrimSpace(argsRaw)
}

// finalizeAnswer forces a text-only response when the tool-step budget is
// exhausted, so the user gets an answer instead of a length-limited silence.
func (s *Server) finalizeAnswer(ctx context.Context, sse *sseWriter, cfg Config, messages []roleMessage, step int) (streamUsage, error) {
	sse.send(map[string]any{"type": "start-step"})
	textID := fmt.Sprintf("text_final_%d", step)
	reasoningID := fmt.Sprintf("reasoning_final_%d", step)
	textOpen := false
	reasoningOpen := false
	closeReasoning := func() {
		if reasoningOpen {
			reasoningOpen = false
			sse.send(map[string]any{"type": "reasoning-end", "id": reasoningID})
		}
	}
	closeText := func() {
		if textOpen {
			textOpen = false
			sse.send(map[string]any{"type": "text-end", "id": textID})
		}
	}
	finalMessages := append(append([]roleMessage(nil), messages...), roleMessage{
		Role: "system",
		Content: "Tool step budget reached. Do not call tools. Answer the user now using the information already gathered; " +
			"if the requested capability does not exist, say so clearly and suggest the closest supported operations.",
	})
	stopKeepalive := sse.startKeepalive(streamKeepaliveInterval)
	turn, err := s.provider.Stream(ctx, cfg, finalMessages, nil, streamCallbacks{
		OnReasoning: func(delta string) {
			if !reasoningOpen {
				reasoningOpen = true
				sse.send(map[string]any{"type": "reasoning-start", "id": reasoningID})
			}
			sse.send(map[string]any{"type": "reasoning-delta", "id": reasoningID, "delta": delta})
		},
		OnText: func(delta string) {
			closeReasoning()
			if !textOpen {
				textOpen = true
				sse.send(map[string]any{"type": "text-start", "id": textID})
			}
			sse.send(map[string]any{"type": "text-delta", "id": textID, "delta": delta})
		},
	})
	stopKeepalive()
	closeReasoning()
	closeText()
	if err != nil {
		return streamUsage{}, err
	}
	sse.send(map[string]any{"type": "finish-step"})
	if turn.Usage.TotalTokens > 0 || turn.Usage.PromptTokens > 0 || turn.Usage.CompletionTokens > 0 {
		sse.send(map[string]any{
			"type":            "message-metadata",
			"messageMetadata": map[string]any{"usage": turn.Usage.metadata()},
		})
	}
	return turn.Usage, nil
}

func (s *Server) resumeApprovedTools(ctx context.Context, sse *sseWriter, sessionID string, pending []pendingApproval, resolved map[string]toolResolution) {
	principal, _ := auth.PrincipalFrom(ctx)
	for _, approval := range pending {
		if ctx.Err() != nil || sse.failed() {
			return
		}

		inputJSON := canonicalInputJSON(approval.input)
		if !approval.approved {
			output := deniedToolOutput("")
			resolved[approval.toolCallID] = toolResolution{Output: output, Denied: true}
			s.auditToolExecution(ctx, sessionID, approval.toolName, inputJSON, "denied", output, 0)
			sse.send(map[string]any{"type": "tool-output-denied", "toolCallId": approval.toolCallID})
			continue
		}

		if _, ok := s.approvals.consume(principal, approval); !ok {
			output := deniedToolOutput("Approval was not recognized, expired, or already used. Request the action again.")
			resolved[approval.toolCallID] = toolResolution{Output: output, Denied: true}
			s.auditToolExecution(ctx, sessionID, approval.toolName, inputJSON, "rejected", output, 0)
			sse.send(map[string]any{"type": "tool-output-denied", "toolCallId": approval.toolCallID})
			continue
		}

		started := time.Now()
		output := s.execTool(ctx, approval.toolName, approval.input)
		s.auditToolExecution(ctx, sessionID, approval.toolName, inputJSON, "approved", output, time.Since(started))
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

func (s *Server) liveContext(ctx context.Context, pc *pageContext, query string) string {
	if s.buildContext != nil {
		return s.buildContext(ctx, pc)
	}
	return buildRuntimeContextWithQuery(ctx, s.host, pc, query)
}

// recentUserContextText collects the last few user messages so app/model
// focus survives short follow-ups like "continue" or "retry".
func recentUserContextText(messages []roleMessage) string {
	const (
		maxRecentUserMessages = 5
		maxPerMessageChars    = 1500
		maxTotalChars         = 4000
	)
	parts := make([]string, 0, maxRecentUserMessages)
	for i := len(messages) - 1; i >= 0 && len(parts) < maxRecentUserMessages; i-- {
		if messages[i].Role != "user" {
			continue
		}
		text := messageText(messages[i])
		if strings.TrimSpace(text) == "" {
			continue
		}
		parts = append(parts, truncateText(text, maxPerMessageChars))
	}
	if len(parts) == 0 {
		return ""
	}
	// Reverse into chronological order for determinism.
	for i, j := 0, len(parts)-1; i < j; i, j = i+1, j-1 {
		parts[i], parts[j] = parts[j], parts[i]
	}
	return truncateText(strings.Join(parts, "\n"), maxTotalChars)
}

func messageText(message roleMessage) string {
	switch content := message.Content.(type) {
	case string:
		return content
	case []chatContentPart:
		var b strings.Builder
		for _, part := range content {
			if part.Type == "text" && strings.TrimSpace(part.Text) != "" {
				if b.Len() > 0 {
					b.WriteString(" ")
				}
				b.WriteString(part.Text)
			}
		}
		return b.String()
	}
	return ""
}

func (s *Server) execTool(ctx context.Context, name string, input map[string]any) toolOutput {
	if name == toolKnowledgeSearch {
		if budget, ok := ctx.Value(toolBudgetKey{}).(*requestToolBudget); ok && budget != nil && !budget.takeKnowledgeSearch() {
			return toolError(fmt.Sprintf(
				"knowledge_search limit reached for this request (%d calls). Do not call knowledge_search or raw search queries again; answer from the results already returned or state clearly that the docs do not cover it.",
				maxKnowledgeSearchPerRequest,
			))
		}
	}
	switch name {
	case toolPlatformShell:
		lines, err := platformCommandLines(input)
		if err != nil {
			msg := err.Error()
			return toolOutput{OK: false, Output: msg, Error: msg}
		}
		return s.execPlatformCommands(ctx, lines)
	case toolPlatformSearch:
		return s.execPlatformSearch(ctx, input)
	case toolKnowledgeSearch:
		return s.execKnowledgeSearch(ctx, input)
	case toolSkillLoad:
		return loadSkillTool(ctx, s.host, stringValue(input["name"]))
	case toolMemorySave:
		return s.execMemorySave(ctx, input)
	case toolAskUser:
		return toolError("ask_user must be handled interactively")
	default:
		msg := "unknown tool " + name
		return toolOutput{OK: false, Output: msg, Error: msg}
	}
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

func retryAfterSeconds(delay time.Duration) int {
	if delay <= 0 {
		return 1
	}
	seconds := int((delay + time.Second - 1) / time.Second)
	if seconds < 1 {
		return 1
	}
	return seconds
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
	mu      sync.Mutex
	w       io.Writer
	flusher http.Flusher
	err     error
}

func newSSEWriter(w http.ResponseWriter) *sseWriter {
	flusher, _ := w.(http.Flusher)
	return &sseWriter{w: w, flusher: flusher}
}

func (s *sseWriter) send(v any) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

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

func (s *sseWriter) comment(text string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.err != nil {
		return false
	}
	if _, err := fmt.Fprintf(s.w, ": %s\n\n", text); err != nil {
		s.err = err
		return false
	}
	if s.flusher != nil {
		s.flusher.Flush()
	}
	return true
}

func (s *sseWriter) failed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.err != nil
}

// startKeepalive writes SSE comments until the returned stop function runs,
// keeping proxies from closing a quiet upstream stream.
func (s *sseWriter) startKeepalive(interval time.Duration) func() {
	if interval <= 0 {
		return func() {}
	}
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-stop:
				return
			case <-ticker.C:
				if !s.comment("keepalive") {
					return
				}
			}
		}
	}()

	var once sync.Once
	return func() {
		once.Do(func() {
			close(stop)
			<-done
		})
	}
}

func (s *sseWriter) done() {
	s.mu.Lock()
	defer s.mu.Unlock()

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
