package ai

import (
	"strings"
	"testing"
)

func TestCompactMessagesDropsOldestUnitsAndKeepsToolGroups(t *testing.T) {
	system := roleMessage{Role: "system", Content: "system prompt"}
	oldUser := roleMessage{Role: "user", Content: "old question"}
	oldAssistant := roleMessage{Role: "assistant", Content: "old answer"}
	middleUser := roleMessage{Role: "user", Content: "middle question"}
	toolAssistant := roleMessage{
		Role: "assistant",
		ToolCalls: []toolCall{{
			ID:       "call_1",
			Type:     "function",
			Function: toolFunction{Name: toolPlatformShell, Arguments: `{"line":"apps"}`},
		}},
	}
	toolResult := roleMessage{Role: "tool", ToolCallID: "call_1", Content: `{"ok":true}`}
	newestUser := roleMessage{Role: "user", Content: "newest question"}

	messages := []roleMessage{system, oldUser, oldAssistant, middleUser, toolAssistant, toolResult, newestUser}
	budget := estimateMessageTokens(system) + estimateMessageTokens(newestUser) + compactionReserve + 5

	compacted, stats := compactMessages(messages, budget)
	if stats.OmittedMessages != 5 {
		t.Fatalf("omitted = %d, want 5 (roles: %v)", stats.OmittedMessages, messageRoles(compacted))
	}
	roles := messageRoles(compacted)
	wantRoles := []string{"system", "system", "user"}
	if strings.Join(roles, ",") != strings.Join(wantRoles, ",") {
		t.Fatalf("roles = %v, want %v", roles, wantRoles)
	}
	if compacted[len(compacted)-1].Content != "newest question" {
		t.Fatalf("newest message = %#v", compacted[len(compacted)-1])
	}
	if !strings.Contains(compacted[1].Content.(string), "omitted") {
		t.Fatalf("missing omission notice: %#v", compacted[1])
	}
	for _, msg := range compacted {
		if msg.Role == "tool" {
			t.Fatal("compaction left an orphan tool result")
		}
	}
}

func TestCompactMessagesKeepsAssistantToolUnitTogether(t *testing.T) {
	system := roleMessage{Role: "system", Content: "system prompt"}
	oldUser := roleMessage{Role: "user", Content: strings.Repeat("old ", 40)}
	assistant := roleMessage{
		Role: "assistant",
		ToolCalls: []toolCall{{
			ID:       "call_1",
			Type:     "function",
			Function: toolFunction{Name: toolPlatformShell, Arguments: `{"line":"ls"}`},
		}},
	}
	toolResult := roleMessage{Role: "tool", ToolCallID: "call_1", Content: `{"ok":true,"output":"apps"}`}
	newestUser := roleMessage{Role: "user", Content: "next"}

	messages := []roleMessage{system, oldUser, assistant, toolResult, newestUser}
	budget := estimateMessageTokens(system) +
		estimateMessagesTokens([]roleMessage{assistant, toolResult}) +
		estimateMessageTokens(newestUser) + compactionReserve + 10

	compacted, stats := compactMessages(messages, budget)
	if stats.OmittedMessages != 1 {
		t.Fatalf("omitted = %d, want 1; roles = %v", stats.OmittedMessages, messageRoles(compacted))
	}
	roles := messageRoles(compacted)
	if strings.Join(roles, ",") != "system,system,assistant,tool,user" {
		t.Fatalf("roles = %v", roles)
	}
}

func TestCompactMessagesKeepsPreviousAssistantTextWhenToolOutputHuge(t *testing.T) {
	system := roleMessage{Role: "system", Content: "system prompt"}
	user := roleMessage{Role: "user", Content: "wipe and reseed"}
	assistant := roleMessage{
		Role:    "assistant",
		Content: "Stage 1: unwind states — batch 4 returns the three batch samples to draft.",
		ToolCalls: []toolCall{{
			ID:       "call_4",
			Type:     "function",
			Function: toolFunction{Name: toolPlatformShell, Arguments: `{"commands":["run mines.returnSampleToDraft id=s1"]}`},
		}},
	}
	hugeTool := roleMessage{Role: "tool", ToolCallID: "call_4", Content: strings.Repeat("x", 40000)}
	latest := roleMessage{Role: "user", Content: "retry the failed change"}

	messages := []roleMessage{system, user, assistant, hugeTool, latest}
	budget := estimateMessageTokens(system) + estimateMessageTokens(latest) + 400
	compacted, stats := compactMessages(messages, budget)
	if stats.OmittedMessages == 0 {
		t.Fatal("expected some messages to be omitted")
	}
	joined := ""
	args := ""
	for _, msg := range compacted {
		if s, ok := msg.Content.(string); ok {
			joined += s + "\n"
		}
		for _, call := range msg.ToolCalls {
			args += call.Function.Arguments + "\n"
		}
	}
	if !strings.Contains(joined, "Stage 1: unwind states") {
		t.Fatalf("previous assistant plan was dropped:\n%s", joined)
	}
	if !strings.Contains(args, "returnSampleToDraft") {
		t.Fatalf("previous tool call arguments were dropped:\n%s", args)
	}
}

func TestCompactMessagesStripsOldImages(t *testing.T) {
	imagePart := chatContentPart{Type: "image_url", ImageURL: &chatImageURL{URL: "data:image/png;base64,abc"}}
	imageMessage := func(text string) roleMessage {
		return roleMessage{Role: "user", Content: []chatContentPart{
			{Type: "text", Text: text},
			imagePart,
		}}
	}

	messages := []roleMessage{
		{Role: "system", Content: "system prompt"},
		imageMessage("first"),
		{Role: "assistant", Content: "ok"},
		imageMessage("second"),
		{Role: "assistant", Content: "ok"},
		imageMessage("third"),
	}

	compacted, stats := compactMessages(messages, 50000)
	if stats.OmittedMessages != 0 {
		t.Fatalf("omitted = %d, want 0", stats.OmittedMessages)
	}
	if stats.ImagesOmitted != 1 {
		t.Fatalf("images omitted = %d, want 1", stats.ImagesOmitted)
	}

	firstParts := compacted[1].Content.([]chatContentPart)
	for _, part := range firstParts {
		if part.Type == "image_url" {
			t.Fatal("old image was kept in provider context")
		}
	}
	if !strings.Contains(firstParts[1].Text, "omitted") {
		t.Fatalf("old image placeholder missing: %#v", firstParts)
	}

	for _, idx := range []int{3, 5} {
		kept := false
		for _, part := range compacted[idx].Content.([]chatContentPart) {
			if part.Type == "image_url" {
				kept = true
			}
		}
		if !kept {
			t.Fatalf("recent image at message %d was stripped", idx)
		}
	}
}

func TestCompactMessagesTrimsOversizedNewestMessage(t *testing.T) {
	messages := []roleMessage{
		{Role: "system", Content: "short system"},
		{Role: "user", Content: strings.Repeat("x", 10000)},
	}

	compacted, stats := compactMessages(messages, 120)
	if len(compacted) != 2 {
		t.Fatalf("compacted length = %d, want 2", len(compacted))
	}
	content, ok := compacted[1].Content.(string)
	if !ok || len(content) >= 10000 {
		t.Fatalf("content was not trimmed: len=%d", len(content))
	}
	if !strings.Contains(content, "truncated") {
		t.Fatalf("trimmed content missing marker: %q", content)
	}
	if stats.EstimatedTokens > 140 {
		t.Fatalf("estimated tokens = %d, want near budget", stats.EstimatedTokens)
	}
}

func messageRoles(messages []roleMessage) []string {
	roles := make([]string, len(messages))
	for i, msg := range messages {
		roles[i] = msg.Role
	}
	return roles
}
