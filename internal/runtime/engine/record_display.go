package engine

import "kaizengo/internal/platform/displaylabel"

// RecordDisplayLabel returns a short title for inbox links and UI chrome.
func RecordDisplayLabel(rec Record) string {
	return displaylabel.FromRecord(rec)
}
