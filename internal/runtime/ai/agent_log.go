package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/host/auth"
)

const (
	defaultAgentLogFile = "agent.log"
	agentLogPathEnv     = "KaizenGo_AI_LOG_FILE"
)

// agentLogger appends one JSON object per line to agent.log (or the configured
// path). A single file handle is opened lazily per write under a mutex so
// concurrent chat requests cannot interleave partial lines.
type agentLogger struct {
	mu   sync.Mutex
	path string
}

func newAgentLogger() *agentLogger {
	path := strings.TrimSpace(os.Getenv(agentLogPathEnv))
	if path == "" {
		path = defaultAgentLogFile
	}
	switch strings.ToLower(path) {
	case "off", "none", "disabled", "-":
		return nil
	}
	return &agentLogger{path: path}
}

func (l *agentLogger) write(entry map[string]any) {
	if l == nil {
		return
	}
	encoded, err := json.Marshal(entry)
	if err != nil {
		fallback := map[string]any{
			"ts":       time.Now().UTC().Format(time.RFC3339Nano),
			"event":    entry["event"],
			"logError": err.Error(),
		}
		if encoded, err = json.Marshal(fallback); err != nil {
			return
		}
	}
	encoded = append(encoded, '\n')

	l.mu.Lock()
	defer l.mu.Unlock()
	if dir := filepath.Dir(l.path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			slog.Warn("ai agent log directory failed", "path", l.path, "err", err)
			return
		}
	}
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		slog.Warn("ai agent log open failed", "path", l.path, "err", err)
		return
	}
	defer f.Close()
	if _, err := f.Write(encoded); err != nil {
		slog.Warn("ai agent log write failed", "path", l.path, "err", err)
	}
}

// logEvent writes a detailed assistant event to the agent log file. All chat
// lifecycle details live here; the normal application logger keeps its concise
// audit lines.
func (s *Server) logEvent(ctx context.Context, event, sessionID string, fields map[string]any) {
	if s == nil || s.agentLog == nil {
		return
	}
	entry := map[string]any{
		"ts":    time.Now().UTC().Format(time.RFC3339Nano),
		"event": event,
	}
	if sessionID != "" {
		entry["sessionId"] = sessionID
	}
	if p, ok := auth.PrincipalFrom(ctx); ok && p != nil {
		entry["userId"] = p.UserID
		entry["orgId"] = p.OrgID
		if strings.TrimSpace(p.Email) != "" {
			entry["userEmail"] = p.Email
		}
		if strings.TrimSpace(p.Name) != "" {
			entry["userName"] = p.Name
		}
		if strings.TrimSpace(p.SessionID) != "" {
			entry["authSessionId"] = p.SessionID
		}
	}
	for k, v := range fields {
		entry[k] = v
	}
	s.agentLog.write(entry)
}

func agentConfigFields(cfg Config) map[string]any {
	return map[string]any{
		"provider":           cfg.EffectiveProvider(),
		"baseUrl":            cfg.BaseURL,
		"model":              cfg.Model,
		"maxSteps":           cfg.MaxSteps,
		"contextTokens":      cfg.ContextTokens,
		"streamIdleSeconds":  cfg.StreamIdleTimeout.Seconds(),
		"toolTimeoutSeconds": cfg.ToolTimeout.Seconds(),
		"hasApiKey":          strings.TrimSpace(cfg.APIKey) != "",
	}
}

func streamUsageLogFields(u streamUsage) map[string]any {
	return map[string]any{
		"promptTokens":     u.PromptTokens,
		"completionTokens": u.CompletionTokens,
		"totalTokens":      u.TotalTokens,
		"reasoningTokens":  u.ReasoningTokens,
		"cachedTokens":     u.CachedTokens,
	}
}

func errorLogString(err error) string {
	if err == nil {
		return ""
	}
	return fmt.Sprint(err)
}
