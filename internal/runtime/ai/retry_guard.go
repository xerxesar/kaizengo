package ai

import (
	"encoding/json"
	"fmt"
	"strings"
)

const (
	maxIdenticalToolFailures = 2
	retryBlockedMarker       = "Automatic retry is blocked"
)

type toolFailure struct {
	fingerprint string
	count       int
}

type toolRetryGuard struct {
	failures map[string]toolFailure
}

func newToolRetryGuard(history []roleMessage) *toolRetryGuard {
	guard := &toolRetryGuard{failures: map[string]toolFailure{}}
	lastUser := -1
	for i, message := range history {
		if message.Role == "user" {
			lastUser = i
		}
	}

	calls := map[string]toolCall{}
	for _, message := range history[lastUser+1:] {
		if message.Role == "assistant" {
			for _, call := range message.ToolCalls {
				calls[call.ID] = call
			}
			continue
		}
		if message.Role != "tool" {
			continue
		}

		call, ok := calls[message.ToolCallID]
		if !ok {
			continue
		}

		content, _ := message.Content.(string)
		var output toolOutput
		if err := json.Unmarshal([]byte(content), &output); err != nil {
			continue
		}
		guard.observe(call.Function.Name, parseToolInput(call.Function.Arguments), output)
	}

	return guard
}

func (g *toolRetryGuard) blocked(name string, input map[string]any) error {
	for _, key := range toolOperationKeys(name, input) {
		failure := g.failures[key]
		if failure.count < maxIdenticalToolFailures {
			continue
		}

		return fmt.Errorf(
			"%s failed %d times with the same error. Automatic retry is blocked; do not call this operation again. Report the blocker and completed work to the user. Last error: %s",
			key,
			failure.count,
			failure.fingerprint,
		)
	}

	return nil
}

func (g *toolRetryGuard) observe(name string, input map[string]any, output toolOutput) {
	if name == toolPlatformShell && len(output.Results) > 0 {
		for _, result := range output.Results {
			g.observeResult(toolOperationKeys(name, map[string]any{"line": result.Line}), result.OK, result.Error, result.Output)
		}
		return
	}

	g.observeResult(toolOperationKeys(name, input), output.OK, output.Error, output.Output)
}

func (g *toolRetryGuard) observeResult(keys []string, ok bool, messages ...string) {
	if !ok && isRetryBlockedMessages(messages...) {
		return
	}

	seen := make(map[string]bool, len(keys))
	for _, key := range keys {
		if seen[key] {
			continue
		}
		seen[key] = true
		if ok {
			delete(g.failures, key)
			continue
		}

		fingerprint := toolErrorFingerprint(messages...)
		if fingerprint == "" {
			continue
		}

		failure := g.failures[key]
		if failure.fingerprint != fingerprint {
			failure = toolFailure{fingerprint: fingerprint}
		}
		failure.count++
		g.failures[key] = failure
	}
}

func toolOperationKeys(name string, input map[string]any) []string {
	if name != toolPlatformShell {
		return []string{name}
	}

	lines, err := platformCommandLines(input)
	if err != nil {
		return []string{name}
	}

	keys := make([]string, 0, len(lines))
	seen := make(map[string]bool, len(lines))
	for _, line := range lines {
		key := platformOperationKey(name, strings.Fields(line))
		if seen[key] {
			continue
		}
		seen[key] = true
		keys = append(keys, key)
	}
	return keys
}

func platformOperationKey(toolName string, fields []string) string {
	if len(fields) == 0 {
		return toolName
	}

	verb := strings.ToLower(fields[0])
	key := toolName + ":" + verb
	if len(fields) < 2 {
		return key
	}

	switch verb {
	case "run", "query", "export", "describe", "open":
		key += ":" + fields[1]
	case "domain", "app", "workflow", "job", "man", "demo":
		key += ":" + strings.ToLower(fields[1])
	}
	return key
}

func isRetryBlockedMessages(messages ...string) bool {
	for _, message := range messages {
		if strings.Contains(message, retryBlockedMarker) {
			return true
		}
	}
	return false
}

func toolErrorFingerprint(messages ...string) string {
	for _, message := range messages {
		message = strings.TrimSpace(message)
		if message != "" {
			return strings.Join(strings.Fields(message), " ")
		}
	}
	return ""
}
