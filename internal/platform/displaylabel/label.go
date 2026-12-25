package displaylabel

import (
	"fmt"
	"strings"
)

// Fields in priority order: display name (displayName/title/label), then
// code, then name. Callers fall back to the record id when these are empty.
var Fields = []string{"displayName", "title", "label", "code", "name"}

// Clean trims whitespace and drops fmt.Sprint(nil) placeholders.
func Clean(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || s == "<nil>" || s == "null" {
		return ""
	}
	return s
}

// FromFields returns the best human label from common record columns.
func FromFields(m map[string]any) string {
	if m == nil {
		return ""
	}
	for _, key := range Fields {
		if label := Clean(fmt.Sprint(m[key])); label != "" {
			return label
		}
	}
	return ""
}

// FromRecord returns the best human label, falling back to the record id.
func FromRecord(m map[string]any) string {
	if label := FromFields(m); label != "" {
		return label
	}
	if m == nil {
		return ""
	}
	return Clean(fmt.Sprint(m["id"]))
}
