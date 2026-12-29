package maps

import (
	"strings"

	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterModelHooks("maps", "attachment", engine.Hooks{
		AfterDelete: deleteAttachmentFile,
	})
}

// deleteAttachmentFile removes the central storage object when an image
// attachment backed by the storage app is deleted. Best-effort: a missing
// storage backend or object must not block deleting the attachment row.
func deleteAttachmentFile(hc engine.HookContext) error {
	if hc.Record == nil {
		return nil
	}
	data, _ := hc.Record["data"].(string)
	data = strings.TrimSpace(data)
	fileID := ""
	for _, prefix := range []string{pstorage.FileURLPrefix, pstorage.PublicURLPrefix} {
		if strings.HasPrefix(data, prefix) {
			fileID = strings.TrimSpace(strings.TrimPrefix(data, prefix))
			break
		}
	}
	if fileID == "" || strings.Contains(fileID, "/") {
		return nil
	}
	svc, err := pstorage.FromHost(hc.Host)
	if err != nil || svc == nil {
		return nil
	}
	_ = svc.Delete(hc.Context, hc.OrgID, fileID)
	return nil
}
