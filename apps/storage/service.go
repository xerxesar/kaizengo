package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/runtime/engine"

	"github.com/google/uuid"
)

// Service implements storage.Service using the central file model and the
// configured S3/SeaweedFS backend.
type Service struct {
	models  *engine.ModelRegistry
	cfg     pstorage.Config
	backend pstorage.Backend

	bucketMu    sync.Mutex
	bucketReady bool
}

func NewService(models *engine.ModelRegistry, cfg pstorage.Config, backend pstorage.Backend) *Service {
	return &Service{models: models, cfg: cfg, backend: backend}
}

func (s *Service) Config() pstorage.Config { return s.cfg }

func (s *Service) maxUploadBytes() int64 {
	if s.cfg.MaxUploadBytes > 0 {
		return s.cfg.MaxUploadBytes
	}
	return pstorage.DefaultMaxUploadBytes
}

func (s *Service) ensureBucket(ctx context.Context) error {
	if s.backend == nil {
		return pstorage.ErrNotConfigured
	}
	s.bucketMu.Lock()
	defer s.bucketMu.Unlock()
	if s.bucketReady {
		return nil
	}
	if err := s.backend.EnsureBucket(ctx); err != nil {
		return err
	}
	s.bucketReady = true
	return nil
}

func (s *Service) Healthy(ctx context.Context) error {
	if s.backend == nil {
		return pstorage.ErrNotConfigured
	}
	if err := s.ensureBucket(ctx); err != nil {
		return err
	}
	return s.backend.Healthy(ctx)
}

func (s *Service) Put(ctx context.Context, opts pstorage.PutOptions, body io.Reader) (*pstorage.File, error) {
	if s.backend == nil {
		return nil, pstorage.ErrNotConfigured
	}
	orgID := strings.TrimSpace(opts.OrgID)
	if orgID == "" {
		return nil, fmt.Errorf("storage: org id is required")
	}
	vis, err := pstorage.NormalizeVisibility(opts.Visibility)
	if err != nil {
		return nil, err
	}
	app := sanitizeApp(opts.App)
	if app == "" {
		app = appName
	}
	name := sanitizeFileName(opts.Name)
	if name == "" {
		name = "file"
	}
	contentType := strings.TrimSpace(opts.ContentType)
	if contentType == "" {
		if guessed := mime.TypeByExtension(strings.ToLower(path.Ext(name))); guessed != "" {
			contentType = guessed
		} else {
			contentType = "application/octet-stream"
		}
	}
	var owner *pstorage.OwnerRef
	if opts.Owner != nil {
		clean := pstorage.OwnerRef{
			App:      strings.TrimSpace(opts.Owner.App),
			Model:    strings.TrimSpace(opts.Owner.Model),
			RecordID: strings.TrimSpace(opts.Owner.RecordID),
		}
		if clean.Empty() {
			owner = nil
		} else if clean.App == "" || clean.Model == "" || clean.RecordID == "" {
			return nil, fmt.Errorf("storage: owner app, model and record id are all required")
		} else {
			owner = &clean
		}
	}
	if err := s.ensureBucket(ctx); err != nil {
		return nil, err
	}
	key := objectKey(s.cfg.KeyPrefix, orgID, app, name)
	obj, err := s.backend.Put(ctx, key, body, contentType, s.maxUploadBytes())
	if err != nil {
		return nil, err
	}
	fields := map[string]any{
		"key":        key,
		"bucket":     s.backend.Bucket(),
		"app":        app,
		"name":       name,
		"mimeType":   contentType,
		"size":       obj.Size,
		"etag":       obj.ETag,
		"visibility": vis,
	}
	if len(opts.Metadata) > 0 {
		fields["metadata"] = opts.Metadata
	}
	if owner != nil {
		fields["ownerApp"] = owner.App
		fields["ownerModel"] = owner.Model
		fields["ownerRecordId"] = owner.RecordID
	}
	authorID := strings.TrimSpace(opts.AuthorID)
	rec, err := s.models.Create(engine.WithInternal(ctx), orgID, authorID, "file", fields)
	if err != nil {
		_ = s.backend.Delete(ctx, key)
		return nil, err
	}
	return fileFromRecord(rec), nil
}

func (s *Service) Stat(ctx context.Context, orgID, id string) (*pstorage.File, error) {
	rec, err := s.models.Get(engine.WithInternal(ctx), orgID, "file", id)
	if err != nil {
		return nil, wrapModelError(err)
	}
	return fileFromRecord(rec), nil
}

func (s *Service) Open(ctx context.Context, orgID, id string) (*pstorage.File, io.ReadCloser, error) {
	f, err := s.Stat(ctx, orgID, id)
	if err != nil {
		return nil, nil, err
	}
	if s.backend == nil {
		return nil, nil, pstorage.ErrNotConfigured
	}
	body, _, err := s.backend.Get(ctx, f.Key)
	if err != nil {
		return nil, nil, wrapModelError(err)
	}
	return f, body, nil
}

func (s *Service) OpenPublic(ctx context.Context, id string) (*pstorage.File, io.ReadCloser, error) {
	rec, err := s.models.GetByID(engine.WithInternal(ctx), "file", id)
	if err != nil {
		return nil, nil, wrapModelError(err)
	}
	f := fileFromRecord(rec)
	if f.Visibility != pstorage.VisibilityPublic {
		return nil, nil, pstorage.ErrNotFound
	}
	if s.backend == nil {
		return nil, nil, pstorage.ErrNotConfigured
	}
	body, _, err := s.backend.Get(ctx, f.Key)
	if err != nil {
		return nil, nil, wrapModelError(err)
	}
	return f, body, nil
}

func (s *Service) Delete(ctx context.Context, orgID, id string) error {
	f, err := s.Stat(ctx, orgID, id)
	if err != nil {
		return err
	}
	if s.backend == nil {
		return pstorage.ErrNotConfigured
	}
	if err := s.backend.Delete(ctx, f.Key); err != nil && !errors.Is(err, pstorage.ErrNotFound) {
		return err
	}
	if err := s.models.Delete(engine.WithInternal(ctx), orgID, "file", id); err != nil {
		return wrapModelError(err)
	}
	return nil
}

func (s *Service) List(ctx context.Context, orgID, app string) ([]pstorage.File, error) {
	recs, err := s.models.List(engine.WithInternal(ctx), orgID, "file")
	if err != nil {
		return nil, err
	}
	app = strings.TrimSpace(app)
	out := make([]pstorage.File, 0, len(recs))
	for _, rec := range recs {
		f := fileFromRecord(rec)
		if app != "" && f.App != app {
			continue
		}
		out = append(out, *f)
	}
	return out, nil
}

func (s *Service) PresignGet(ctx context.Context, orgID, id string, ttl time.Duration) (string, time.Time, error) {
	f, err := s.Stat(ctx, orgID, id)
	if err != nil {
		return "", time.Time{}, err
	}
	if s.backend == nil {
		return "", time.Time{}, pstorage.ErrNotConfigured
	}
	return s.backend.PresignGet(ctx, f.Key, ttl)
}

func fileFromRecord(rec engine.Record) *pstorage.File {
	f := &pstorage.File{
		ID:            recString(rec, "id"),
		OrgID:         recString(rec, "orgId"),
		AuthorID:      recString(rec, "authorId"),
		App:           recString(rec, "app"),
		Key:           recString(rec, "key"),
		Bucket:        recString(rec, "bucket"),
		Name:          recString(rec, "name"),
		MimeType:      recString(rec, "mimeType"),
		Size:          recInt64(rec, "size"),
		ETag:          recString(rec, "etag"),
		Visibility:    recString(rec, "visibility"),
		Metadata:      decodeMetadata(rec["metadata"]),
		OwnerApp:      recString(rec, "ownerApp"),
		OwnerModel:    recString(rec, "ownerModel"),
		OwnerRecordID: recString(rec, "ownerRecordId"),
		CreatedAt:     recString(rec, "createdAt"),
		UpdatedAt:     recString(rec, "updatedAt"),
	}
	f.URL = pstorage.FileURL(f.ID)
	if f.Visibility == pstorage.VisibilityPublic {
		f.PublicURL = pstorage.PublicURL(f.ID)
	}
	return f
}

func decodeMetadata(raw any) map[string]any {
	switch v := raw.(type) {
	case map[string]any:
		if len(v) == 0 {
			return nil
		}
		return v
	case string:
		v = strings.TrimSpace(v)
		if v == "" || v == "null" {
			return nil
		}
		var out map[string]any
		if err := json.Unmarshal([]byte(v), &out); err != nil {
			return nil
		}
		if len(out) == 0 {
			return nil
		}
		return out
	default:
		return nil
	}
}

func recString(rec engine.Record, key string) string {
	if rec == nil {
		return ""
	}
	switch v := rec[key].(type) {
	case string:
		return v
	case []byte:
		return string(v)
	case nil:
		return ""
	default:
		return fmt.Sprint(v)
	}
}

func recInt64(rec engine.Record, key string) int64 {
	if rec == nil {
		return 0
	}
	switch v := rec[key].(type) {
	case int64:
		return v
	case int:
		return int64(v)
	case int32:
		return int64(v)
	case float64:
		return int64(v)
	case json.Number:
		n, _ := v.Int64()
		return n
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(v), 10, 64)
		return n
	default:
		return 0
	}
}

func wrapModelError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pstorage.ErrNotFound) {
		return err
	}
	if strings.Contains(strings.ToLower(err.Error()), "record not found") {
		return pstorage.ErrNotFound
	}
	return err
}

func objectKey(prefix, orgID, app, name string) string {
	ext := strings.ToLower(path.Ext(name))
	if len([]rune(ext)) > 12 || strings.ContainsAny(ext, `/\`) {
		ext = ""
	}
	base := strings.TrimSuffix(name, path.Ext(name))
	base = sanitizeFileName(base)
	if base == "" {
		base = "file"
	}
	runes := []rune(base)
	if len(runes) > 60 {
		base = string(runes[:60])
	}
	key := fmt.Sprintf("orgs/%s/%s/%s-%s%s", sanitizeSegment(orgID), app, uuid.NewString(), base, ext)
	if p := strings.Trim(strings.TrimSpace(prefix), "/"); p != "" {
		key = p + "/" + key
	}
	return key
}

func sanitizeApp(app string) string {
	app = strings.ToLower(strings.TrimSpace(app))
	var b strings.Builder
	for _, r := range app {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			b.WriteRune(r)
		}
	}
	out := strings.Trim(b.String(), "-_")
	if len(out) > 40 {
		out = out[:40]
	}
	return out
}

func sanitizeSegment(value string) string {
	value = strings.TrimSpace(value)
	var b strings.Builder
	for _, r := range value {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	out := strings.Trim(b.String(), "_")
	if out == "" {
		return "org"
	}
	return out
}

func sanitizeFileName(name string) string {
	name = strings.ReplaceAll(strings.TrimSpace(name), `\`, "/")
	name = path.Base(name)
	var b strings.Builder
	for _, r := range name {
		switch {
		case unicode.IsControl(r) || r == '"' || r == '/' || r == '\\':
			continue
		case unicode.IsSpace(r):
			b.WriteByte('-')
		case unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' || r == '.':
			b.WriteRune(r)
		default:
			b.WriteByte('-')
		}
	}
	out := strings.Trim(b.String(), "-.")
	if out == "" || out == "." || out == ".." {
		return ""
	}
	runes := []rune(out)
	if len(runes) > 120 {
		out = string(runes[len(runes)-120:])
	}
	return out
}
