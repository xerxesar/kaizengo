package workflow

import (
	"fmt"
	"strings"
)

// CleanLinkLabel drops empty and fmt.Sprint(nil) placeholders from link text.
func CleanLinkLabel(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || s == "<nil>" || s == "null" {
		return ""
	}
	return s
}

// LabelFromFields picks a human label from common record columns.
func LabelFromFields(m map[string]any) string {
	if m == nil {
		return ""
	}
	for _, key := range []string{"code", "title", "name", "label", "displayName"} {
		if lab := CleanLinkLabel(fmt.Sprint(m[key])); lab != "" {
			return lab
		}
	}
	return ""
}

// DisplayLabel returns the best label for a link, falling back to id.
func (r RecordLink) DisplayLabel() string {
	if lab := CleanLinkLabel(r.Label); lab != "" {
		return lab
	}
	if id := CleanLinkLabel(r.ID); id != "" {
		return id
	}
	return ""
}