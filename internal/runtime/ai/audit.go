package ai

import (
	"context"
	"log/slog"
	"time"

	"kaizengo/internal/host/auth"
)

const (
	maxAuditInputChars = 4000
	maxAuditErrorChars = 500
)

func (s *Server) logger() *slog.Logger {
	if s != nil && s.host != nil && s.host.Log != nil {
		return s.host.Log
	}
	return slog.Default()
}

func principalAuditAttrs(ctx context.Context) []any {
	principal, ok := auth.PrincipalFrom(ctx)
	if !ok {
		return nil
	}
	return []any{"userId", principal.UserID, "orgId", principal.OrgID}
}

func (s *Server) auditToolExecution(ctx context.Context, sessionID, toolName, input, decision string, output toolOutput, duration time.Duration) {
	attrs := []any{
		"event", "ai.tool",
		"sessionId", sessionID,
		"tool", toolName,
		"decision", decision,
		"input", truncateText(input, maxAuditInputChars),
		"ok", output.OK,
		"changed", output.Changed,
		"durationMs", duration.Milliseconds(),
	}
	if output.Error != "" {
		attrs = append(attrs, "error", truncateText(output.Error, maxAuditErrorChars))
	}
	attrs = append(attrs, principalAuditAttrs(ctx)...)
	s.logger().Info("ai tool execution", attrs...)
	s.logEvent(ctx, "tool.execution", sessionID, map[string]any{
		"tool":       toolName,
		"decision":   decision,
		"input":      input,
		"ok":         output.OK,
		"changed":    output.Changed,
		"durationMs": duration.Milliseconds(),
		"output":     output,
	})
}

func (s *Server) auditApprovalRequest(ctx context.Context, sessionID, approvalID, toolCallID, toolName, input string) {
	attrs := []any{
		"event", "ai.approval",
		"sessionId", sessionID,
		"approvalId", approvalID,
		"toolCallId", toolCallID,
		"tool", toolName,
		"decision", "requested",
		"input", truncateText(input, maxAuditInputChars),
	}
	attrs = append(attrs, principalAuditAttrs(ctx)...)
	s.logger().Info("ai approval requested", attrs...)
	s.logEvent(ctx, "approval.request", sessionID, map[string]any{
		"approvalId": approvalID,
		"toolCallId": toolCallID,
		"tool":       toolName,
		"decision":   "requested",
		"input":      input,
	})
}

func (s *Server) auditChatUsage(ctx context.Context, sessionID, model string, maxSteps int, usage streamUsage) {
	attrs := []any{
		"event", "ai.chat",
		"sessionId", sessionID,
		"model", model,
		"maxSteps", maxSteps,
		"promptTokens", usage.PromptTokens,
		"completionTokens", usage.CompletionTokens,
		"totalTokens", usage.TotalTokens,
		"reasoningTokens", usage.ReasoningTokens,
		"cachedTokens", usage.CachedTokens,
	}
	attrs = append(attrs, principalAuditAttrs(ctx)...)
	s.logger().Info("ai chat usage", attrs...)
	s.logEvent(ctx, "chat.usage", sessionID, map[string]any{
		"model":    model,
		"maxSteps": maxSteps,
		"usage":    streamUsageLogFields(usage),
	})
}
