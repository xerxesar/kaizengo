package engine

import (
	"fmt"
	"strings"
)

// RecordDisplayLabel returns a short title for inbox links and UI chrome.
func RecordDisplayLabel(rec Record) string {
	for _, key := range []string{"code", "title", "name", "label", "displayName"} {
		if lab := cleanDisplayText(fmt.Sprint(rec[key])); lab != "" {
			return lab
		}
	}
	if id := strings.TrimSpace(fmt.Sprint(rec["id"])); id != "" && id != "<nil>" {
		return id
	}
	return ""
}

func cleanDisplayText(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || s == "<nil>" || s == "null" {
		return ""
	}
	return s
}