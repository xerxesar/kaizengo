package shell

import (
	"encoding/json"
	"fmt"
	"strings"
)

const batchUsage = "batch <changes-json> | batch <<EOF … EOF"

// cmdBatch runs UI-style atomic saves through platformSaveBatch. Each change
// has a field (an app.command operation or GraphQL mutation field), optional
// key, and args object. Args may reference an earlier result with
// {"$ref":"key.id"}; the whole list commits or rolls back in one transaction.
func cmdBatch(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: %s", batchUsage)
	}
	raw := strings.TrimSpace(strings.Join(args, " "))
	var entries []any
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		return "", nil, fmt.Errorf("batch expects a JSON array of changes (wrap the JSON in single quotes, e.g. batch '[{\"field\":\"app.command\",\"args\":{...}}]', or use a <<EOF heredoc; inner double quotes must reach the parser): %w", err)
	}
	if len(entries) == 0 {
		return "no changes", map[string]any{}, nil
	}

	changes := make([]any, 0, len(entries))
	for i, item := range entries {
		entry, ok := item.(map[string]any)
		if !ok {
			return "", nil, fmt.Errorf("change %d: must be a JSON object", i+1)
		}
		field, _ := entry["field"].(string)
		field = strings.TrimSpace(field)
		if field == "" {
			return "", nil, fmt.Errorf("change %d: field is required", i+1)
		}

		var argsText string
		switch value := entry["args"].(type) {
		case nil:
			argsText = "{}"
		case string:
			argsText = strings.TrimSpace(value)
			if argsText == "" {
				argsText = "{}"
			}
			var argsObj map[string]any
			if err := json.Unmarshal([]byte(argsText), &argsObj); err != nil {
				return "", nil, fmt.Errorf("change %d (%s): args must be a JSON object: %w", i+1, field, err)
			}
		default:
			encoded, err := json.Marshal(value)
			if err != nil {
				return "", nil, fmt.Errorf("change %d (%s): encode args: %w", i+1, field, err)
			}
			argsText = string(encoded)
		}

		change := map[string]any{"field": field, "args": argsText}
		if key, ok := entry["key"]; ok && key != nil {
			keyText, ok := key.(string)
			if !ok {
				return "", nil, fmt.Errorf("change %d (%s): key must be a string", i+1, field)
			}
			if keyText = strings.TrimSpace(keyText); keyText != "" {
				change["key"] = keyText
			}
		}
		changes = append(changes, change)
	}

	data, err := s.ex.Exec(
		s.ctx,
		`mutation($changes: [PlatformSaveChange!]!) { platformSaveBatch(changes: $changes) }`,
		map[string]any{"changes": changes},
	)
	if err != nil {
		return "", nil, err
	}
	encoded, _ := data["platformSaveBatch"].(string)
	result := map[string]any{}
	if strings.TrimSpace(encoded) != "" {
		if err := json.Unmarshal([]byte(encoded), &result); err != nil {
			return "", nil, fmt.Errorf("platformSaveBatch returned invalid JSON: %w", err)
		}
	}
	return prettyJSON(result), result, nil
}
