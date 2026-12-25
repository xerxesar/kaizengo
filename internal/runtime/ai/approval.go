package ai

import (
	"encoding/json"
	"strings"
)

// toolResolution is the result of a tool call whose approval was answered on a
// previous request. It is folded into the conversation history before the model
// continues.
type toolResolution struct {
	Output toolOutput
	Denied bool
}

type pendingApproval struct {
	toolCallID string
	toolName   string
	input      map[string]any
	approved   bool
}

// collectPendingApprovals finds tool calls the client has approved or denied
// but that the server has not executed yet. AI SDK marks those parts as
// approval-responded; once the server streams a result the part becomes
// output-available, output-error, or output-denied.
func collectPendingApprovals(messages []uiMessage) []pendingApproval {
	var pending []pendingApproval
	seen := map[string]bool{}

	for _, message := range messages {
		if message.Role != "assistant" {
			continue
		}

		for _, part := range message.Parts {
			if part.State != "approval-responded" || part.Approval == nil {
				continue
			}

			name := uiToolName(part)
			if name == "" || part.ToolCallID == "" || seen[part.ToolCallID] {
				continue
			}

			seen[part.ToolCallID] = true
			approved := part.Approval.Approved != nil && *part.Approval.Approved
			pending = append(pending, pendingApproval{
				toolCallID: part.ToolCallID,
				toolName:   name,
				input:      parseToolInput(string(part.Input)),
				approved:   approved,
			})
		}
	}

	return pending
}

func uiToolName(part uiPart) string {
	if part.ToolName != "" {
		return part.ToolName
	}

	if strings.HasPrefix(part.Type, "tool-") {
		return strings.TrimPrefix(part.Type, "tool-")
	}

	return ""
}

func uiToolPart(part uiPart) bool {
	return part.Type == "dynamic-tool" || strings.HasPrefix(part.Type, "tool-")
}

func deniedToolOutput(reason string) toolOutput {
	message := strings.TrimSpace(reason)
	if message == "" {
		message = "Command denied by user."
	}

	return toolOutput{OK: false, Output: message, Error: message}
}

func encodeToolOutput(output toolOutput) string {
	encoded, err := json.Marshal(output)
	if err != nil {
		return "{}"
	}

	return string(encoded)
}

// toolNeedsApproval marks commands that can change KaizenGo state. Read-only
// CLI operations run immediately; mutations wait for an explicit user decision.
func toolNeedsApproval(name string, input map[string]any) bool {
	if name != toolPlatformShell {
		return false
	}

	lines, err := platformCommandLines(input)
	if err != nil {
		return false
	}
	for _, line := range lines {
		if lineNeedsApproval(line) {
			return true
		}
	}
	return false
}

func lineNeedsApproval(line string) bool {
	fields := strings.Fields(strings.TrimSpace(line))
	if len(fields) == 0 {
		return false
	}

	command := strings.ToLower(fields[0])

	switch command {
	case "help", "man", "whoami", "apps", "ls", "describe", "query", "open", "plugins":
		return false

	case "run", "batch":
		return true

	case "gql":
		return gqlNeedsApproval(line)

	case "app":
		if len(fields) < 2 || strings.EqualFold(fields[1], "list") {
			return false
		}

		return true

	case "workflow":
		if len(fields) < 2 {
			return false
		}

		switch strings.ToLower(fields[1]) {
		case "runs", "show", "notifications":
			return false
		}

		return true

	case "job":
		if len(fields) < 2 {
			return false
		}

		switch strings.ToLower(fields[1]) {
		case "runs", "show":
			return false
		}

		return true

	case "domain":
		if len(fields) < 2 {
			return false
		}

		switch strings.ToLower(fields[1]) {
		case "list", "ls", "show", "get",
			"show-view", "show-menu", "show-query", "show-command", "show-model", "show-policy",
			"history", "log", "conflicts", "diff", "export", "backup":
			return false
		}

		return true
	}

	return false
}

func gqlNeedsApproval(line string) bool {
	fields := strings.Fields(strings.TrimSpace(line))
	if len(fields) < 2 {
		return false
	}

	document := strings.TrimLeft(strings.Join(fields[1:], " "), "\"'")
	lower := strings.ToLower(document)

	return !(strings.HasPrefix(lower, "{") || strings.HasPrefix(lower, "query"))
}
