package workflow

import "kaizengo/internal/platform/displaylabel"

// CleanLinkLabel drops empty and fmt.Sprint(nil) placeholders from link text.
func CleanLinkLabel(s string) string {
	return displaylabel.Clean(s)
}

// LabelFromFields picks a human label from common record columns.
func LabelFromFields(m map[string]any) string {
	return displaylabel.FromFields(m)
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
