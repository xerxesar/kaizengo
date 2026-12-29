// Package storage defines the platform contract for central object storage.
//
// The central `storage` app (apps/storage) owns the configured S3/SeaweedFS
// backend and the persisted file metadata. Other apps declare
// `uses: [storage.files]`, depend on `storage`, and obtain the service with
// FromHost instead of importing the app package.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/host/module"
)

const (
	// ServiceName is the host-bag key for the central storage service.
	ServiceName = "storage"
	// Capability is the app.yaml capability provided by apps/storage.
	Capability = "storage.files"

	VisibilityPrivate = "private"
	VisibilityPublic  = "public"

	// FileURLPrefix serves private files through the session + ACL route.
	FileURLPrefix = "/api/storage/files/"
	// PublicURLPrefix serves files marked public without a session.
	PublicURLPrefix = "/api/storage/public/"

	DefaultMaxUploadBytes int64 = 100 << 20 // 100 MiB
	DefaultPresignTTL           = 5 * time.Minute
	MaxPresignTTL               = 24 * time.Hour
)

var (
	ErrNotConfigured = errors.New("storage backend is not configured")
	ErrNotFound      = errors.New("storage file not found")
	ErrTooLarge      = errors.New("file is too large")
	ErrAlreadyExists = errors.New("storage resource already exists")
)

// Config is the runtime S3/SeaweedFS configuration. Secrets stay server-side;
// the GraphQL status field exposes only safe values.
type Config struct {
	Endpoint       string
	Region         string
	Bucket         string
	AccessKey      string
	SecretKey      string
	KeyPrefix      string
	MaxUploadBytes int64
}

// ConfigFromEnv reads the KaizenGo_S3_* environment variables.
func ConfigFromEnv() Config {
	maxMB := int(DefaultMaxUploadBytes >> 20)
	if raw := strings.TrimSpace(os.Getenv("KaizenGo_S3_MAX_UPLOAD_MB")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			maxMB = n
		}
	}
	cfg := Config{
		Endpoint:       strings.TrimSpace(os.Getenv("KaizenGo_S3_ENDPOINT")),
		Region:         strings.TrimSpace(os.Getenv("KaizenGo_S3_REGION")),
		Bucket:         strings.TrimSpace(os.Getenv("KaizenGo_S3_BUCKET")),
		AccessKey:      strings.TrimSpace(os.Getenv("KaizenGo_S3_ACCESS_KEY")),
		SecretKey:      strings.TrimSpace(os.Getenv("KaizenGo_S3_SECRET_KEY")),
		KeyPrefix:      strings.TrimSpace(os.Getenv("KaizenGo_S3_PREFIX")),
		MaxUploadBytes: int64(maxMB) << 20,
	}
	if cfg.Region == "" {
		cfg.Region = "us-east-1"
	}
	if cfg.Bucket == "" {
		cfg.Bucket = "kaizengo"
	}
	return cfg
}

// Configured reports whether enough env is present to talk to S3.
func (c Config) Configured() bool {
	return strings.TrimSpace(c.Endpoint) != "" &&
		strings.TrimSpace(c.Bucket) != "" &&
		strings.TrimSpace(c.AccessKey) != "" &&
		strings.TrimSpace(c.SecretKey) != ""
}

// MaxUploadMB returns the configured upload limit in MiB.
func (c Config) MaxUploadMB() int {
	size := c.MaxUploadBytes
	if size <= 0 {
		size = DefaultMaxUploadBytes
	}
	return int((size + (1 << 20) - 1) >> 20)
}

// Object is the object-store view of a stored file.
type Object struct {
	Key          string
	Size         int64
	ContentType  string
	ETag         string
	LastModified time.Time
}

// Backend is one object-store implementation (S3 behind SeaweedFS).
type Backend interface {
	Bucket() string
	Endpoint() string
	Region() string
	EnsureBucket(ctx context.Context) error
	Put(ctx context.Context, key string, body io.Reader, contentType string, maxBytes int64) (Object, error)
	Get(ctx context.Context, key string) (io.ReadCloser, Object, error)
	Head(ctx context.Context, key string) (Object, error)
	Delete(ctx context.Context, key string) error
	PresignGet(ctx context.Context, key string, ttl time.Duration) (string, time.Time, error)
	Healthy(ctx context.Context) error
}

// BucketBackend is implemented by object-store backends that can manage
// multiple buckets and scope object operations to a chosen bucket.
type BucketBackend interface {
	ListBuckets(ctx context.Context) ([]string, error)
	CreateBucket(ctx context.Context, bucket string) error
	DeleteBucket(ctx context.Context, bucket string) error
	ForBucket(bucket string) Backend
}

// OwnerRef ties a stored file to an app record. When set, the central HTTP
// routes and GraphQL surface require the caller to be allowed to read the
// owning record (or update it for metadata changes and deletes).
type OwnerRef struct {
	App      string `json:"app"`
	Model    string `json:"model"`
	RecordID string `json:"recordId"`
}

// Empty reports whether no owner reference fields are set.
func (o OwnerRef) Empty() bool {
	return o.App == "" && o.Model == "" && o.RecordID == ""
}

// PutOptions describes an upload through the central storage service.
type PutOptions struct {
	OrgID       string
	AuthorID    string
	App         string
	Bucket      string // optional bucket name; empty uses the configured default
	FolderID    string // optional storage.folder record id
	Name        string
	ContentType string
	Visibility  string
	Metadata    map[string]any
	Owner       *OwnerRef
}

// File is the public metadata record for a stored file.
type File struct {
	ID            string         `json:"id"`
	OrgID         string         `json:"orgId"`
	AuthorID      string         `json:"authorId"`
	App           string         `json:"app"`
	Key           string         `json:"key"`
	Bucket        string         `json:"bucket"`
	FolderID      string         `json:"folderId,omitempty"`
	FolderPath    string         `json:"folderPath,omitempty"`
	Name          string         `json:"name"`
	MimeType      string         `json:"mimeType"`
	Size          int64          `json:"size"`
	ETag          string         `json:"etag"`
	Visibility    string         `json:"visibility"`
	Metadata      map[string]any `json:"metadata,omitempty"`
	OwnerApp      string         `json:"ownerApp,omitempty"`
	OwnerModel    string         `json:"ownerModel,omitempty"`
	OwnerRecordID string         `json:"ownerRecordId,omitempty"`
	URL           string         `json:"url"`
	PublicURL     string         `json:"publicUrl,omitempty"`
	CreatedAt     string         `json:"createdAt"`
	UpdatedAt     string         `json:"updatedAt"`
}

// OwnerRef returns the file's owner reference (zero value when unattached).
func (f File) OwnerRef() OwnerRef {
	return OwnerRef{App: f.OwnerApp, Model: f.OwnerModel, RecordID: f.OwnerRecordID}
}

// Service is the in-process API other apps use for central file storage.
type Service interface {
	Config() Config
	Healthy(ctx context.Context) error
	Put(ctx context.Context, opts PutOptions, body io.Reader) (*File, error)
	Stat(ctx context.Context, orgID, id string) (*File, error)
	Open(ctx context.Context, orgID, id string) (*File, io.ReadCloser, error)
	OpenPublic(ctx context.Context, id string) (*File, io.ReadCloser, error)
	Delete(ctx context.Context, orgID, id string) error
	List(ctx context.Context, orgID, app string) ([]File, error)
	PresignGet(ctx context.Context, orgID, id string, ttl time.Duration) (string, time.Time, error)
}

// FromHost returns the central storage service from the host bag.
func FromHost(host *module.Host) (Service, error) {
	if host == nil {
		return nil, fmt.Errorf("storage: host is nil")
	}
	raw, ok := host.Lookup(ServiceName)
	if !ok {
		return nil, fmt.Errorf("storage: service %q is not registered (is the storage app loaded?)", ServiceName)
	}
	svc, ok := raw.(Service)
	if !ok || svc == nil {
		return nil, fmt.Errorf("storage: service %q has unexpected type %T", ServiceName, raw)
	}
	return svc, nil
}

// NormalizeVisibility validates the requested visibility and defaults it to private.
func NormalizeVisibility(v string) (string, error) {
	v = strings.ToLower(strings.TrimSpace(v))
	if v == "" {
		return VisibilityPrivate, nil
	}
	switch v {
	case VisibilityPrivate, VisibilityPublic:
		return v, nil
	default:
		return "", fmt.Errorf("visibility must be %q or %q", VisibilityPrivate, VisibilityPublic)
	}
}

// FileURL returns the session/ACL-protected relative URL for a file id.
func FileURL(id string) string { return FileURLPrefix + id }

// PublicURL returns the public relative URL for a file id.
func PublicURL(id string) string { return PublicURLPrefix + id }
