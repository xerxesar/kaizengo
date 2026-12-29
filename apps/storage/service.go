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
	models *engine.ModelRegistry

	cfgMu   sync.RWMutex
	cfg     pstorage.Config
	backend pstorage.Backend

	bucketMu sync.Mutex
	buckets  map[string]bool
}

func NewService(models *engine.ModelRegistry, cfg pstorage.Config, backend pstorage.Backend) *Service {
	return &Service{models: models, cfg: cfg, backend: backend, buckets: map[string]bool{}}
}

func (s *Service) snapshot() (pstorage.Config, pstorage.Backend) {
	s.cfgMu.RLock()
	defer s.cfgMu.RUnlock()
	return s.cfg, s.backend
}

func (s *Service) Config() pstorage.Config {
	cfg, _ := s.snapshot()
	return cfg
}

func (s *Service) maxUploadBytes() int64 {
	cfg, _ := s.snapshot()
	return maxUploadBytesFor(cfg)
}

func maxUploadBytesFor(cfg pstorage.Config) int64 {
	if cfg.MaxUploadBytes > 0 {
		return cfg.MaxUploadBytes
	}
	return pstorage.DefaultMaxUploadBytes
}

func backendForBucketIn(cfg pstorage.Config, backend pstorage.Backend, bucket string) (pstorage.Backend, error) {
	if backend == nil {
		return nil, pstorage.ErrNotConfigured
	}
	bucket = strings.TrimSpace(bucket)
	if bucket == "" || bucket == cfg.Bucket || bucket == backend.Bucket() {
		return backend, nil
	}
	mb, ok := backend.(pstorage.BucketBackend)
	if !ok {
		return nil, fmt.Errorf("storage: backend does not support multiple buckets")
	}
	return mb.ForBucket(bucket), nil
}

func (s *Service) backendForBucket(bucket string) (pstorage.Backend, error) {
	cfg, backend := s.snapshot()
	return backendForBucketIn(cfg, backend, bucket)
}

func (s *Service) ensureBucketFor(ctx context.Context, bucket string) error {
	cfg, backend := s.snapshot()
	if backend == nil {
		return pstorage.ErrNotConfigured
	}
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		bucket = cfg.Bucket
	}
	b, err := backendForBucketIn(cfg, backend, bucket)
	if err != nil {
		return err
	}
	s.bucketMu.Lock()
	defer s.bucketMu.Unlock()
	if s.buckets == nil {
		s.buckets = map[string]bool{}
	}
	if s.buckets[bucket] {
		return nil
	}
	if err := b.EnsureBucket(ctx); err != nil {
		return err
	}
	s.buckets[bucket] = true
	return nil
}

func (s *Service) ensureBucket(ctx context.Context) error {
	cfg := s.Config()
	return s.ensureBucketFor(ctx, cfg.Bucket)
}

func (s *Service) bucketAPI() (pstorage.BucketBackend, error) {
	_, backend := s.snapshot()
	if backend == nil {
		return nil, pstorage.ErrNotConfigured
	}
	api, ok := backend.(pstorage.BucketBackend)
	if !ok {
		return nil, fmt.Errorf("storage: backend does not support bucket management")
	}
	return api, nil
}

func (s *Service) ListBuckets(ctx context.Context) ([]string, error) {
	api, err := s.bucketAPI()
	if err != nil {
		return nil, err
	}
	return api.ListBuckets(ctx)
}

func (s *Service) CreateBucket(ctx context.Context, name string) error {
	api, err := s.bucketAPI()
	if err != nil {
		return err
	}
	return api.CreateBucket(ctx, name)
}

func (s *Service) DeleteBucket(ctx context.Context, name string) error {
	api, err := s.bucketAPI()
	if err != nil {
		return err
	}
	return api.DeleteBucket(ctx, name)
}

func (s *Service) Healthy(ctx context.Context) error {
	_, backend := s.snapshot()
	if backend == nil {
		return pstorage.ErrNotConfigured
	}
	if err := s.ensureBucket(ctx); err != nil {
		return err
	}
	return backend.Healthy(ctx)
}

func (s *Service) Put(ctx context.Context, opts pstorage.PutOptions, body io.Reader) (*pstorage.File, error) {
	cfg, currentBackend := s.snapshot()
	if currentBackend == nil {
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
	bucket := strings.TrimSpace(opts.Bucket)
	if bucket == "" {
		bucket = cfg.Bucket
	}
	if bucket != cfg.Bucket {
		existing, err := s.models.ListBy(engine.WithInternal(ctx), orgID, "bucket", "name", bucket)
		if err != nil {
			return nil, err
		}
		if len(existing) == 0 {
			return nil, fmt.Errorf("storage: bucket %q not found", bucket)
		}
	}
	var folderID, folderPath string
	if fid := strings.TrimSpace(opts.FolderID); fid != "" {
		folder, err := s.models.Get(engine.WithInternal(ctx), orgID, "folder", fid)
		if err != nil {
			return nil, fmt.Errorf("storage: folder not found: %w", wrapModelError(err))
		}
		if bn := recString(folder, "bucketName"); bn != "" && bn != bucket {
			return nil, fmt.Errorf("storage: folder belongs to bucket %q, not %q", bn, bucket)
		}
		folderID = fid
		folderPath = recString(folder, "path")
	}
	if err := s.ensureBucketFor(ctx, bucket); err != nil {
		return nil, err
	}
	backend, err := backendForBucketIn(cfg, currentBackend, bucket)
	if err != nil {
		return nil, err
	}
	key := objectKey(cfg.KeyPrefix, orgID, app, folderPath, name)
	obj, err := backend.Put(ctx, key, body, contentType, maxUploadBytesFor(cfg))
	if err != nil {
		return nil, err
	}
	fields := map[string]any{
		"key":        key,
		"bucket":     bucket,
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
	if folderID != "" {
		fields["folderId"] = folderID
		fields["folderPath"] = folderPath
	}
	authorID := strings.TrimSpace(opts.AuthorID)
	rec, err := s.models.Create(engine.WithInternal(ctx), orgID, authorID, "file", fields)
	if err != nil {
		_ = backend.Delete(ctx, key)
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
	backend, err := s.backendForBucket(f.Bucket)
	if err != nil {
		return nil, nil, err
	}
	body, _, err := backend.Get(ctx, f.Key)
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
	backend, err := s.backendForBucket(f.Bucket)
	if err != nil {
		return nil, nil, err
	}
	body, _, err := backend.Get(ctx, f.Key)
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
	backend, err := s.backendForBucket(f.Bucket)
	if err != nil {
		return err
	}
	if err := backend.Delete(ctx, f.Key); err != nil && !errors.Is(err, pstorage.ErrNotFound) {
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
	backend, err := s.backendForBucket(f.Bucket)
	if err != nil {
		return "", time.Time{}, err
	}
	return backend.PresignGet(ctx, f.Key, ttl)
}

func fileFromRecord(rec engine.Record) *pstorage.File {
	f := &pstorage.File{
		ID:            recString(rec, "id"),
		OrgID:         recString(rec, "orgId"),
		AuthorID:      recString(rec, "authorId"),
		App:           recString(rec, "app"),
		Key:           recString(rec, "key"),
		Bucket:        recString(rec, "bucket"),
		FolderID:      recString(rec, "folderId"),
		FolderPath:    recString(rec, "folderPath"),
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

func objectKey(prefix, orgID, app, folderPath, name string) string {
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
	group := folderPath
	if group == "" {
		group = app
	}
	key := fmt.Sprintf("orgs/%s/%s/%s-%s%s", sanitizeSegment(orgID), strings.Trim(group, "/"), uuid.NewString(), base, ext)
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
