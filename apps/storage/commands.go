package storage

import (
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterQueryHandler(appName, "file", handleGetFile)
	engine.RegisterCommandHandler(appName, "updateFile", handleUpdateFile)
	engine.RegisterCommandHandler(appName, "deleteFile", handleDeleteFile)
}

func serviceFromHost(host *module.Host) (*Service, error) {
	raw, ok := host.Lookup(pstorage.ServiceName)
	if !ok {
		return nil, pstorage.ErrNotConfigured
	}
	svc, ok := raw.(*Service)
	if !ok || svc == nil {
		return nil, pstorage.ErrNotConfigured
	}
	return svc, nil
}

func handleGetFile(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	rec, err := c.Models.Get(c.Context, c.OrgID, "file", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	if err := authorizeOwnerRecord(c.Context, c.Host, c.OrgID, acl.ActRead, fileFromRecord(rec).OwnerRef()); err != nil {
		return nil, err
	}
	return rec, nil
}

func handleUpdateFile(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	svc, err := serviceFromHost(c.Host)
	if err != nil {
		return nil, err
	}
	file, err := svc.Stat(c.Context, c.OrgID, id)
	if err != nil {
		return nil, err
	}
	if err := authorizeStorageFile(c.Context, c.Host, acl.ActUpdate, file); err != nil {
		return nil, err
	}
	fields := map[string]any{}
	if raw, ok := args["name"]; ok {
		name := strings.TrimSpace(fmt.Sprint(raw))
		if name == "" {
			return nil, fmt.Errorf("name cannot be empty")
		}
		fields["name"] = name
	}
	if raw, ok := args["visibility"]; ok && raw != nil {
		visibility := strings.TrimSpace(fmt.Sprint(raw))
		if visibility != "" {
			fields["visibility"] = visibility
		}
	}
	if len(fields) == 0 {
		return nil, fmt.Errorf("nothing to update")
	}
	if _, err := c.Models.Update(engine.WithInternal(c.Context), c.OrgID, "file", id, fields); err != nil {
		return nil, wrapModelError(err)
	}
	rec, err := c.Models.Get(c.Context, c.OrgID, "file", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	return rec, nil
}

func handleDeleteFile(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	svc, err := serviceFromHost(c.Host)
	if err != nil {
		return nil, err
	}
	file, err := svc.Stat(c.Context, c.OrgID, id)
	if err != nil {
		return nil, err
	}
	if err := authorizeStorageFile(c.Context, c.Host, acl.ActDelete, file); err != nil {
		return nil, err
	}
	if err := svc.Delete(c.Context, c.OrgID, id); err != nil {
		return nil, err
	}
	return true, nil
}
