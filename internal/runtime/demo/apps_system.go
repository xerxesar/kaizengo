package demo

import (
	"fmt"

	"kaizengo/internal/platform/search"
)

func seedAppman(e *env) error {
	e.note("apps are derived from loaded modules; no table rows to seed")
	return nil
}

func seedAudit(e *env) error {
	e.note("audit events are written to application logs; no persisted demo rows")
	return nil
}

func seedSettings(e *env) error {
	e.note("settings are global configuration; no per-org demo rows")
	return nil
}

func seedStatus(e *env) error {
	e.note("status exposes health information; no data models to seed")
	return nil
}

func seedTypesense(e *env) error {
	models := []struct{ app, model string }{
		{"hellospec", "greeting"},
		{"identity", "user"},
		{"identity", "organization"},
		{"identity", "company"},
		{"identity", "site"},
		{"identity", "project"},
	}
	total := 0
	for _, m := range models {
		n, err := search.ReindexModel(e.ctx, m.app, m.model)
		if err != nil {
			e.note(fmt.Sprintf("reindex %s.%s failed: %v", m.app, m.model, err))
			continue
		}
		total += n
	}
	if total > 0 {
		e.created += total
		e.note(fmt.Sprintf("reindexed %d search documents", total))
	} else if e.notes == "" {
		e.note("search index reindexed (no indexed models)")
	}
	return nil
}
