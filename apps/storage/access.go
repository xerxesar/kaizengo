package storage

import (
	"context"
	"fmt"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func lookupAuthorizer(host *module.Host) (acl.Authorizer, error) {
	if host == nil {
		return nil, fmt.Errorf("storage: host is nil")
	}
	raw, ok := host.Lookup(acl.ServiceName)
	if !ok {
		return nil, fmt.Errorf("storage: authorization service unavailable")
	}
	authz, ok := raw.(acl.Authorizer)
	if !ok || authz == nil {
		return nil, fmt.Errorf("storage: authorization service unavailable")
	}
	return authz, nil
}

func fileACLRecord(f *pstorage.File) map[string]any {
	if f == nil {
		return nil
	}
	return map[string]any{
		"id":            f.ID,
		"orgId":         f.OrgID,
		"authorId":      f.AuthorID,
		"app":           f.App,
		"visibility":    f.Visibility,
		"ownerApp":      f.OwnerApp,
		"ownerModel":    f.OwnerModel,
		"ownerRecordId": f.OwnerRecordID,
	}
}

// authorizeStorageFile enforces both the central storage.file policy and, when
// the file is attached to an app record, the owner record's own ACL. Attached
// files therefore cannot be opened by users who cannot read the owning record.
func authorizeStorageFile(ctx context.Context, host *module.Host, action string, f *pstorage.File) error {
	if f == nil {
		return pstorage.ErrNotFound
	}
	authz, err := lookupAuthorizer(host)
	if err != nil {
		return err
	}
	if err := authz.MustAllow(ctx, acl.Check{
		OrgID:    f.OrgID,
		Resource: "storage.file",
		Action:   action,
		Record:   fileACLRecord(f),
	}); err != nil {
		return err
	}
	return authorizeOwnerRecord(ctx, host, f.OrgID, action, f.OwnerRef())
}

// authorizeOwnerRecord checks the owner record's ACL. Mutating a file requires
// update access on the owner record; reading/attaching requires read access.
func authorizeOwnerRecord(ctx context.Context, host *module.Host, orgID, action string, owner pstorage.OwnerRef) error {
	if owner.Empty() {
		return nil
	}
	if owner.App == "" || owner.Model == "" || owner.RecordID == "" {
		return fmt.Errorf("storage: owner app, model and record id are all required")
	}
	models, err := engine.ModelsFromHost(host, owner.App)
	if err != nil {
		return auth.ErrForbidden
	}
	rec, err := models.Get(engine.WithInternal(ctx), orgID, owner.Model, owner.RecordID)
	if err != nil {
		return auth.ErrForbidden
	}
	authz, err := lookupAuthorizer(host)
	if err != nil {
		return err
	}
	ownerAction := acl.ActRead
	if action == acl.ActUpdate || action == acl.ActDelete {
		ownerAction = acl.ActUpdate
	}
	return authz.MustAllow(ctx, acl.Check{
		OrgID:    orgID,
		Resource: owner.App + "." + owner.Model,
		Action:   ownerAction,
		Record:   map[string]any(rec),
	})
}
