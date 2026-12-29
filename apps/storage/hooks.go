package storage

import (
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterModelHooks(appName, "file", engine.Hooks{
		Compute: map[string]func(engine.HookContext) (any, error){
			"url":       computeURL,
			"publicUrl": computePublicURL,
		},
	})
}

func hookString(hc engine.HookContext, key string) string {
	if v, ok := hc.Fields[key]; ok && v != nil {
		if s, ok := v.(string); ok {
			return s
		}
	}
	if v, ok := hc.Record[key]; ok && v != nil {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

func computeURL(hc engine.HookContext) (any, error) {
	id := hookString(hc, "id")
	if id == "" {
		return "", nil
	}
	return pstorage.FileURL(id), nil
}

func computePublicURL(hc engine.HookContext) (any, error) {
	if hookString(hc, "visibility") != pstorage.VisibilityPublic {
		return "", nil
	}
	id := hookString(hc, "id")
	if id == "" {
		return "", nil
	}
	return pstorage.PublicURL(id), nil
}
