package storage

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler(appName, "createBucket", handleCreateBucket)
	engine.RegisterCommandHandler(appName, "updateBucket", handleUpdateBucket)
	engine.RegisterCommandHandler(appName, "deleteBucket", handleDeleteBucket)
	engine.RegisterCommandHandler(appName, "createFolder", handleCreateFolder)
	engine.RegisterCommandHandler(appName, "updateFolder", handleUpdateFolder)
	engine.RegisterCommandHandler(appName, "deleteFolder", handleDeleteFolder)
}

func normalizeBucketName(raw string) (string, error) {
	name := strings.ToLower(strings.TrimSpace(raw))
	if len(name) < 3 || len(name) > 63 {
		return "", fmt.Errorf("bucket name must be 3-63 characters")
	}
	for i, r := range name {
		ok := (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '.'
		if !ok {
			return "", fmt.Errorf("bucket name may only contain lowercase letters, numbers, dots and hyphens")
		}
		if (i == 0 || i == len(name)-1) && (r == '-' || r == '.') {
			return "", fmt.Errorf("bucket name must start and end with a letter or number")
		}
	}
	if strings.Contains(name, "..") {
		return "", fmt.Errorf("bucket name cannot contain consecutive dots")
	}
	return name, nil
}

func normalizeFolderPath(raw string) (string, error) {
	value := strings.ReplaceAll(strings.TrimSpace(raw), `\`, "/")
	parts := strings.Split(value, "/")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if part == "." || part == ".." {
			return "", fmt.Errorf("folder path cannot contain '.' or '..'")
		}
		var b strings.Builder
		for _, r := range part {
			switch {
			case unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' || r == '.':
				b.WriteRune(r)
			case unicode.IsSpace(r):
				b.WriteByte('-')
			default:
				return "", fmt.Errorf("folder segment %q contains unsupported characters", part)
			}
		}
		seg := strings.Trim(b.String(), ".-")
		if seg == "" {
			return "", fmt.Errorf("folder segment cannot be empty")
		}
		if len([]rune(seg)) > 120 {
			return "", fmt.Errorf("folder segment is too long")
		}
		out = append(out, seg)
	}
	if len(out) == 0 {
		return "", fmt.Errorf("folder path is required")
	}
	if len(out) > 20 {
		return "", fmt.Errorf("folder path has too many levels")
	}
	path := strings.Join(out, "/")
	if len(path) > 512 {
		return "", fmt.Errorf("folder path is too long")
	}
	return path, nil
}

func (s *Service) ensureDefaultBucketRecord(ctx context.Context, orgID, authorID string) (engine.Record, error) {
	name := strings.TrimSpace(s.Config().Bucket)
	if name == "" {
		return nil, fmt.Errorf("storage: default bucket is not configured")
	}
	recs, err := s.models.ListBy(engine.WithInternal(ctx), orgID, "bucket", "name", name)
	if err == nil && len(recs) > 0 {
		return recs[0], nil
	}
	rec, err := s.models.Create(engine.WithInternal(ctx), orgID, authorID, "bucket", map[string]any{
		"name":        name,
		"displayName": name,
		"description": "Configured default bucket",
		"isDefault":   true,
	})
	if err != nil {
		if again, lerr := s.models.ListBy(engine.WithInternal(ctx), orgID, "bucket", "name", name); lerr == nil && len(again) > 0 {
			return again[0], nil
		}
		return nil, err
	}
	return rec, nil
}

// filterBucketList lazily exposes the configured default bucket in the bucket
// catalog for the current organization.
func filterBucketList(ctx context.Context, host *module.Host, records []engine.Record) ([]engine.Record, error) {
	p, ok := auth.PrincipalFrom(ctx)
	if !ok || p == nil {
		return records, nil
	}
	svc, err := serviceFromHost(host)
	if err != nil {
		return records, nil
	}
	name := strings.TrimSpace(svc.Config().Bucket)
	if name == "" {
		return records, nil
	}
	for _, rec := range records {
		if recString(rec, "name") == name {
			return records, nil
		}
	}
	rec, err := svc.ensureDefaultBucketRecord(ctx, p.OrgID, p.UserID)
	if err != nil {
		return nil, err
	}
	return append(records, rec), nil
}

func handleCreateBucket(c engine.HandlerCtx, args map[string]any) (any, error) {
	svc, err := serviceFromHost(c.Host)
	if err != nil {
		return nil, err
	}
	rawName, _ := args["name"].(string)
	name, err := normalizeBucketName(rawName)
	if err != nil {
		return nil, err
	}
	if name == strings.TrimSpace(svc.Config().Bucket) {
		return nil, fmt.Errorf("%w: bucket %q is the configured default bucket", pstorage.ErrAlreadyExists, name)
	}
	all, err := c.Models.ListAll(engine.WithInternal(c.Context), "bucket")
	if err != nil {
		return nil, err
	}
	for _, rec := range all {
		if recString(rec, "name") == name {
			return nil, fmt.Errorf("%w: bucket %q already exists", pstorage.ErrAlreadyExists, name)
		}
	}
	displayName := strings.TrimSpace(fmt.Sprint(args["displayName"]))
	if displayName == "" || displayName == "<nil>" {
		displayName = name
	}
	description := ""
	if raw, ok := args["description"]; ok && raw != nil {
		description = strings.TrimSpace(fmt.Sprint(raw))
	}
	if err := svc.CreateBucket(c.Context, name); err != nil {
		return nil, fmt.Errorf("create bucket %q: %w", name, err)
	}
	rec, err := c.Models.Create(engine.WithInternal(c.Context), c.OrgID, c.UserID, "bucket", map[string]any{
		"name":        name,
		"displayName": displayName,
		"description": description,
		"isDefault":   false,
	})
	if err != nil {
		_ = svc.DeleteBucket(c.Context, name)
		return nil, err
	}
	return rec, nil
}

func handleUpdateBucket(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	current, err := c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "bucket", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	if raw, ok := args["name"]; ok && raw != nil {
		name := strings.ToLower(strings.TrimSpace(fmt.Sprint(raw)))
		if name != "" && name != recString(current, "name") {
			return nil, fmt.Errorf("bucket name cannot be changed")
		}
	}
	fields := map[string]any{}
	if raw, ok := args["displayName"]; ok && raw != nil {
		fields["displayName"] = strings.TrimSpace(fmt.Sprint(raw))
	}
	if raw, ok := args["description"]; ok && raw != nil {
		fields["description"] = strings.TrimSpace(fmt.Sprint(raw))
	}
	if len(fields) == 0 {
		return c.Models.Get(c.Context, c.OrgID, "bucket", id)
	}
	if _, err := c.Models.Update(engine.WithInternal(c.Context), c.OrgID, "bucket", id, fields); err != nil {
		return nil, wrapModelError(err)
	}
	return c.Models.Get(c.Context, c.OrgID, "bucket", id)
}

func handleDeleteBucket(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	rec, err := c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "bucket", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	name := recString(rec, "name")
	svc, err := serviceFromHost(c.Host)
	if err != nil {
		return nil, err
	}
	if recBool(rec, "isDefault") || name == strings.TrimSpace(svc.Config().Bucket) {
		return nil, fmt.Errorf("the default bucket cannot be deleted")
	}
	files, err := c.Models.ListBy(engine.WithInternal(c.Context), c.OrgID, "file", "bucket", name)
	if err != nil {
		return nil, err
	}
	if len(files) > 0 {
		return nil, fmt.Errorf("bucket %q is not empty (%d files)", name, len(files))
	}
	folders, err := c.Models.ListBy(engine.WithInternal(c.Context), c.OrgID, "folder", "bucketName", name)
	if err != nil {
		return nil, err
	}
	if len(folders) > 0 {
		return nil, fmt.Errorf("bucket %q still has %d folder(s)", name, len(folders))
	}
	if err := svc.DeleteBucket(c.Context, name); err != nil && !errors.Is(err, pstorage.ErrNotFound) {
		return nil, fmt.Errorf("delete bucket %q: %w", name, err)
	}
	if err := c.Models.Delete(engine.WithInternal(c.Context), c.OrgID, "bucket", id); err != nil {
		return nil, wrapModelError(err)
	}
	return true, nil
}

func handleCreateFolder(c engine.HandlerCtx, args map[string]any) (any, error) {
	bucketID, _ := args["bucketId"].(string)
	bucketID = strings.TrimSpace(bucketID)
	if bucketID == "" {
		return nil, fmt.Errorf("bucketId is required")
	}
	name := strings.TrimSpace(fmt.Sprint(args["name"]))
	if name == "" || name == "<nil>" {
		return nil, fmt.Errorf("name is required")
	}
	pathRaw := ""
	if raw, ok := args["path"]; ok && raw != nil {
		pathRaw = strings.TrimSpace(fmt.Sprint(raw))
	}
	if pathRaw == "" {
		pathRaw = name
	}
	path, err := normalizeFolderPath(pathRaw)
	if err != nil {
		return nil, err
	}
	bucket, err := c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "bucket", bucketID)
	if err != nil {
		return nil, fmt.Errorf("bucket not found")
	}
	bucketName := recString(bucket, "name")
	existing, err := c.Models.ListBy(engine.WithInternal(c.Context), c.OrgID, "folder", "bucketId", bucketID)
	if err != nil {
		return nil, err
	}
	for _, rec := range existing {
		if recString(rec, "path") == path {
			return nil, fmt.Errorf("%w: folder %q already exists in bucket %q", pstorage.ErrAlreadyExists, path, bucketName)
		}
	}
	description := ""
	if raw, ok := args["description"]; ok && raw != nil {
		description = strings.TrimSpace(fmt.Sprint(raw))
	}
	return c.Models.Create(engine.WithInternal(c.Context), c.OrgID, c.UserID, "folder", map[string]any{
		"bucketId":    bucketID,
		"bucketName":  bucketName,
		"name":        name,
		"path":        path,
		"description": description,
	})
}

func handleUpdateFolder(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	current, err := c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "folder", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	if raw, ok := args["bucketId"]; ok && raw != nil {
		bucketID := strings.TrimSpace(fmt.Sprint(raw))
		if bucketID != "" && bucketID != recString(current, "bucketId") {
			return nil, fmt.Errorf("folder bucket cannot be changed")
		}
	}
	fields := map[string]any{}
	if raw, ok := args["name"]; ok && raw != nil {
		name := strings.TrimSpace(fmt.Sprint(raw))
		if name == "" {
			return nil, fmt.Errorf("name cannot be empty")
		}
		fields["name"] = name
	}
	if raw, ok := args["description"]; ok && raw != nil {
		fields["description"] = strings.TrimSpace(fmt.Sprint(raw))
	}
	if len(fields) == 0 {
		return c.Models.Get(c.Context, c.OrgID, "folder", id)
	}
	if _, err := c.Models.Update(engine.WithInternal(c.Context), c.OrgID, "folder", id, fields); err != nil {
		return nil, wrapModelError(err)
	}
	return c.Models.Get(c.Context, c.OrgID, "folder", id)
}

func handleDeleteFolder(c engine.HandlerCtx, args map[string]any) (any, error) {
	id, _ := args["id"].(string)
	id = strings.TrimSpace(id)
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	rec, err := c.Models.Get(engine.WithInternal(c.Context), c.OrgID, "folder", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	files, err := c.Models.ListBy(engine.WithInternal(c.Context), c.OrgID, "file", "folderId", id)
	if err != nil {
		return nil, err
	}
	if len(files) > 0 {
		return nil, fmt.Errorf("folder %q is not empty (%d files)", recString(rec, "path"), len(files))
	}
	path := recString(rec, "path")
	if path != "" {
		siblings, err := c.Models.ListBy(engine.WithInternal(c.Context), c.OrgID, "folder", "bucketId", recString(rec, "bucketId"))
		if err != nil {
			return nil, err
		}
		prefix := path + "/"
		for _, other := range siblings {
			if recString(other, "id") == id {
				continue
			}
			if strings.HasPrefix(recString(other, "path"), prefix) {
				return nil, fmt.Errorf("folder %q has subfolders", path)
			}
		}
	}
	if err := c.Models.Delete(engine.WithInternal(c.Context), c.OrgID, "folder", id); err != nil {
		return nil, wrapModelError(err)
	}
	return true, nil
}

// recBool is a small local reader for boolean model fields.
func recBool(rec engine.Record, key string) bool {
	if rec == nil {
		return false
	}
	b, _ := rec[key].(bool)
	return b
}
