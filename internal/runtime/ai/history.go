package ai

import (
	"fmt"
	"strings"
)

const (
	approxCharsPerToken = 4
	imagePromptTokens   = 1024
	recentImageMessages = 2
	compactionReserve   = 40
	omittedImageMarker  = "[Earlier image omitted]"
)

type compactionStats struct {
	OmittedMessages int
	EstimatedTokens int
	ImagesOmitted   int
}

// compactMessages keeps the most recent conversation units inside the token
// budget. System messages are always kept, old images are replaced with a text
// placeholder, and assistant tool calls stay grouped with their tool results.
func compactMessages(messages []roleMessage, budgetTokens int) ([]roleMessage, compactionStats) {
	if budgetTokens <= 0 {
		budgetTokens = defaultContextTokens
	}
	if len(messages) == 0 {
		return messages, compactionStats{}
	}

	processed, stats := stripOldImages(messages, recentImageMessages)

	systemCount := 0
	for systemCount < len(processed) && processed[systemCount].Role == "system" {
		systemCount++
	}
	systemMessages := processed[:systemCount]
	conversation := processed[systemCount:]
	if len(conversation) == 0 {
		stats.EstimatedTokens = estimateMessagesTokens(processed)
		return processed, stats
	}

	remaining := budgetTokens - estimateMessagesTokens(systemMessages) - compactionReserve
	if remaining < 0 {
		remaining = 0
	}

	units := groupConversationUnits(conversation)
	keptReversed := make([][]roleMessage, 0, len(units))
	used := 0
	for i := len(units) - 1; i >= 0; i-- {
		unit := units[i]
		cost := estimateMessagesTokens(unit)
		if used+cost <= remaining {
			keptReversed = append(keptReversed, unit)
			used += cost
			continue
		}
		if len(keptReversed) == 0 {
			trimmed := trimUnitToTokens(unit, remaining)
			keptReversed = append(keptReversed, trimmed)
			used += estimateMessagesTokens(trimmed)
			break
		}
		// Still keep a compact version of the immediately preceding turn:
		// shrink bulky tool outputs first so the assistant's plan/text and the
		// exact command arguments survive compaction.
		if left := remaining - used; left > 80 {
			trimmed := trimUnitToTokens(trimToolOutputs(unit), left)
			if estimateMessagesTokens(trimmed) > 0 {
				keptReversed = append(keptReversed, trimmed)
			}
		}
		break
	}

	kept := reverseUnits(keptReversed)
	keptMessages := make([]roleMessage, 0, len(conversation))
	for _, unit := range kept {
		keptMessages = append(keptMessages, unit...)
	}
	stats.OmittedMessages = len(conversation) - len(keptMessages)

	out := make([]roleMessage, 0, systemCount+len(keptMessages)+1)
	out = append(out, systemMessages...)
	if stats.OmittedMessages > 0 {
		out = append(out, roleMessage{
			Role:    "system",
			Content: fmt.Sprintf("Note: %d earlier conversation messages were omitted to fit the model context budget.", stats.OmittedMessages),
		})
	}
	out = append(out, keptMessages...)
	stats.EstimatedTokens = estimateMessagesTokens(out)
	return out, stats
}

func stripOldImages(messages []roleMessage, keepRecent int) ([]roleMessage, compactionStats) {
	stats := compactionStats{}
	if len(messages) == 0 {
		return messages, stats
	}

	out := make([]roleMessage, len(messages))
	copy(out, messages)
	userMessagesWithImages := 0
	for i := len(out) - 1; i >= 0; i-- {
		msg := &out[i]
		if msg.Role != "user" {
			continue
		}
		parts, ok := msg.Content.([]chatContentPart)
		if !ok || !hasImagePart(parts) {
			continue
		}
		userMessagesWithImages++
		if userMessagesWithImages <= keepRecent {
			continue
		}

		updated := make([]chatContentPart, 0, len(parts))
		replaced := false
		for _, part := range parts {
			if part.Type == "image_url" {
				stats.ImagesOmitted++
				if !replaced {
					updated = append(updated, chatContentPart{Type: "text", Text: omittedImageMarker})
					replaced = true
				}
				continue
			}
			updated = append(updated, part)
		}
		msg.Content = updated
	}
	return out, stats
}

func hasImagePart(parts []chatContentPart) bool {
	for _, part := range parts {
		if part.Type == "image_url" {
			return true
		}
	}
	return false
}

func groupConversationUnits(conversation []roleMessage) [][]roleMessage {
	units := make([][]roleMessage, 0, len(conversation))
	for i := 0; i < len(conversation); i++ {
		msg := conversation[i]
		if msg.Role == "assistant" {
			unit := []roleMessage{msg}
			for i+1 < len(conversation) && conversation[i+1].Role == "tool" {
				i++
				unit = append(unit, conversation[i])
			}
			units = append(units, unit)
			continue
		}
		if msg.Role == "tool" {
			if len(units) > 0 {
				units[len(units)-1] = append(units[len(units)-1], msg)
				continue
			}
		}
		units = append(units, []roleMessage{msg})
	}
	return units
}

func reverseUnits(units [][]roleMessage) [][]roleMessage {
	for i, j := 0, len(units)-1; i < j; i, j = i+1, j-1 {
		units[i], units[j] = units[j], units[i]
	}
	return units
}

// trimToolOutputs shrinks bulky tool results in a conversation unit while
// leaving user/assistant text and tool-call arguments intact.
func trimToolOutputs(unit []roleMessage) []roleMessage {
	out := make([]roleMessage, len(unit))
	copy(out, unit)
	for i := range out {
		if out[i].Role != "tool" {
			continue
		}
		if text, ok := out[i].Content.(string); ok && len(text) > 240 {
			out[i].Content = truncateText(text, 240)
		}
	}
	return out
}

func trimUnitToTokens(unit []roleMessage, maxTokens int) []roleMessage {
	out := make([]roleMessage, len(unit))
	copy(out, unit)

	remaining := maxTokens
	for i := range out {
		cost := estimateMessageTokens(out[i])
		if cost <= remaining {
			remaining -= cost
			continue
		}
		out[i] = trimMessageToTokens(out[i], remaining)
		remaining -= estimateMessageTokens(out[i])
		if remaining < 0 {
			remaining = 0
		}
	}
	return out
}

func trimMessageToTokens(msg roleMessage, maxTokens int) roleMessage {
	if maxTokens < 0 {
		maxTokens = 0
	}
	overhead := 4
	if len(msg.ToolCalls) > 0 {
		overhead += 8
	}
	if msg.ToolCallID != "" {
		overhead += 4
	}
	contentBudget := maxTokens - overhead
	if contentBudget < 1 {
		contentBudget = 1
	}

	switch content := msg.Content.(type) {
	case string:
		msg.Content = truncateText(content, contentBudget*approxCharsPerToken)
	case []chatContentPart:
		parts := make([]chatContentPart, 0, len(content))
		remainingChars := contentBudget * approxCharsPerToken
		for _, part := range content {
			if part.Type == "image_url" {
				if remainingChars >= imagePromptTokens*approxCharsPerToken {
					parts = append(parts, part)
					remainingChars -= imagePromptTokens * approxCharsPerToken
				} else {
					parts = append(parts, chatContentPart{Type: "text", Text: omittedImageMarker})
					remainingChars -= len(omittedImageMarker)
				}
				continue
			}
			if part.Type == "text" {
				text := part.Text
				if len(text) > remainingChars {
					text = truncateText(text, remainingChars)
				}
				remainingChars -= len(text)
				part.Text = text
			}
			parts = append(parts, part)
		}
		msg.Content = parts
	}
	return msg
}

func estimateMessagesTokens(messages []roleMessage) int {
	total := 0
	for _, msg := range messages {
		total += estimateMessageTokens(msg)
	}
	return total
}

func estimateMessageTokens(msg roleMessage) int {
	tokens := 4
	tokens += estimateContentTokens(msg.Content)
	for _, call := range msg.ToolCalls {
		tokens += 8
		tokens += estimateTextTokens(call.Function.Name)
		tokens += estimateTextTokens(call.Function.Arguments)
	}
	if msg.ToolCallID != "" {
		tokens += 4
	}
	return tokens
}

func estimateContentTokens(content any) int {
	switch value := content.(type) {
	case string:
		return estimateTextTokens(value)
	case []chatContentPart:
		total := 0
		for _, part := range value {
			if part.Type == "image_url" {
				total += imagePromptTokens
				continue
			}
			total += estimateTextTokens(part.Text)
		}
		return total
	default:
		return 0
	}
}

func estimateTextTokens(text string) int {
	if strings.TrimSpace(text) == "" {
		return 0
	}
	return (len(text) + approxCharsPerToken - 1) / approxCharsPerToken
}
