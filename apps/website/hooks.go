package website

import (
	"strings"

	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterModelHooks("website", "page", engine.Hooks{
		BeforeCreate: ensurePageMeta,
		BeforeUpdate: ensureTranslationIdUpdate,
	})
	engine.RegisterModelHooks("website", "content_entry", engine.Hooks{
		BeforeCreate: ensureEntryMeta,
		BeforeUpdate: ensureTranslationIdUpdate,
	})
}

func ensurePageMeta(hc engine.HookContext) error {
	if err := ensureAuthor(hc); err != nil {
		return err
	}
	return ensureTranslationIdCreate(hc)
}

func ensureEntryMeta(hc engine.HookContext) error {
	if err := ensureAuthor(hc); err != nil {
		return err
	}
	return ensureTranslationIdCreate(hc)
}

func ensureTranslationIdCreate(hc engine.HookContext) error {
	if hc.Fields == nil {
		hc.Fields = map[string]any{}
	}
	if strings.TrimSpace(recString(engine.Record(hc.Fields), "translationId")) == "" {
		if hc.RecordID != "" {
			hc.Fields["translationId"] = hc.RecordID
		}
	}
	return nil
}

func ensureTranslationIdUpdate(hc engine.HookContext) error {
	if hc.Fields == nil {
		hc.Fields = map[string]any{}
	}
	if strings.TrimSpace(recString(hc.Record, "translationId")) == "" && strings.TrimSpace(recString(engine.Record(hc.Fields), "translationId")) == "" {
		id := strings.TrimSpace(hc.RecordID)
		if id == "" {
			id = recString(hc.Record, "id")
		}
		if id != "" {
			hc.Fields["translationId"] = id
		}
	}
	return nil
}

// ensureAuthor stamps the readonly author relation from the creating user.
// The engine also records the builtin author_id; this relation is what the
// admin UI exposes as the automatic, readonly author field.
func ensureAuthor(hc engine.HookContext) error {
	if hc.Fields == nil {
		hc.Fields = map[string]any{}
	}
	if hc.UserID == "" {
		return nil
	}
	current := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(recString(engine.Record(hc.Fields), "author")), "<nil>"))
	if current == "" || current == "nil" {
		hc.Fields["author"] = hc.UserID
	}
	return nil
}
