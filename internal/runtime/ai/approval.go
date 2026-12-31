package ai

import (
	"strings"

	"kaizengo/internal/runtime/shell"
)

// toolResolution is the result of a tool call whose approval was answered on a
// previous request. It is folded into the conversation history before the model
// continues.
type toolResolution struct {
	Output toolOutput
	Denied bool
}

type pendingApproval struct {
	approvalID string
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
				approvalID: part.Approval.ID,
				toolCallID: part.ToolCallID,
				toolName:   name,
				input:      parseToolInput(string(part.Input)),
				approved:   approved,
			})
		}
	}

	return pending
}

// retryGuardHistory removes pending approval tool results before rebuilding
// the retry guard. convertUIMessages represents an unresolved approval-responded
// part as a synthetic "cancelled/interrupted" error; that is not a real
// execution failure and must not trip the circuit breaker when the user
// approves the call.
func retryGuardHistory(history []roleMessage, pending []pendingApproval) []roleMessage {
	if len(pending) == 0 {
		return history
	}
	skip := make(map[string]bool, len(pending))
	for _, approval := range pending {
		if approval.toolCallID != "" {
			skip[approval.toolCallID] = true
		}
	}
	if len(skip) == 0 {
		return history
	}
	out := make([]roleMessage, 0, len(history))
	for _, message := range history {
		if message.Role == "tool" && skip[message.ToolCallID] {
			continue
		}
		out = append(out, message)
	}
	return out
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
	return string(modelToolOutputRaw(output))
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
		// Invalid/unknown commands are rejected before execution by validation
		// and must not turn a batch into an approval prompt.
		if shell.CheckLine(line) != nil {
			continue
		}
		if lineNeedsApproval(line) {
			return true
		}
	}
	return false
}

func lineNeedsApproval(line string) bool {
	return shell.LineNeedsApproval(line)
}
