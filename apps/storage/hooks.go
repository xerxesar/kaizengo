package storage

import (
	"context"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterModelHooks(appName, "file", engine.Hooks{
		Compute: map[string]func(engine.HookContext) (any, error){
			"url":       computeURL,
			"publicUrl": computePublicURL,
		},
		ListFilter: filterFileList,
	})
	engine.RegisterModelHooks(appName, "bucket", engine.Hooks{
		ListFilter: filterBucketList,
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

// filterFileList hides owned files whose owner record the caller cannot read.
// It runs for GraphQL list/count/group queries; trusted internal service calls
// and already-authorized single-record operations are unaffected.
func filterFileList(ctx context.Context, host *module.Host, records []engine.Record) ([]engine.Record, error) {
	p, ok := auth.PrincipalFrom(ctx)
	if !ok || p == nil {
		return []engine.Record{}, nil
	}
	authz, err := lookupAuthorizer(host)
	if err != nil {
		return nil, err
	}
	cache := map[string]bool{}
	out := make([]engine.Record, 0, len(records))
	for _, rec := range records {
		owner := pstorage.OwnerRef{
			App:      recString(rec, "ownerApp"),
			Model:    recString(rec, "ownerModel"),
			RecordID: recString(rec, "ownerRecordId"),
		}
		if owner.Empty() {
			out = append(out, rec)
			continue
		}
		key := owner.App + "\x00" + owner.Model + "\x00" + owner.RecordID
		allowed, seen := cache[key]
		if !seen {
			allowed, err = canReadOwnerRecord(ctx, host, authz, p.OrgID, owner)
			if err != nil {
				return nil, err
			}
			cache[key] = allowed
		}
		if allowed {
			out = append(out, rec)
		}
	}
	return out, nil
}

func canReadOwnerRecord(
	ctx context.Context,
	host *module.Host,
	authz acl.Authorizer,
	orgID string,
	owner pstorage.OwnerRef,
) (bool, error) {
	if owner.App == "" || owner.Model == "" || owner.RecordID == "" {
		return false, nil
	}
	models, err := engine.ModelsFromHost(host, owner.App)
	if err != nil {
		return false, nil
	}
	rec, err := models.GetByID(engine.WithInternal(ctx), owner.Model, owner.RecordID)
	if err != nil {
		return false, nil
	}
	if recString(rec, "orgId") != orgID {
		return false, nil
	}
	decision, err := authz.Can(ctx, acl.Check{
		OrgID:    orgID,
		Resource: owner.App + "." + owner.Model,
		Action:   acl.ActRead,
		Record:   map[string]any(rec),
	})
	if err != nil {
		return false, err
	}
	return decision.Allowed, nil
}
