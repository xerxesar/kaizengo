package storage

import (
	"testing"
)

func TestConfigFromEnvDefaults(t *testing.T) {
	t.Setenv("KaizenGo_S3_ENDPOINT", "")
	t.Setenv("KaizenGo_S3_REGION", "")
	t.Setenv("KaizenGo_S3_BUCKET", "")
	t.Setenv("KaizenGo_S3_ACCESS_KEY", "")
	t.Setenv("KaizenGo_S3_SECRET_KEY", "")
	t.Setenv("KaizenGo_S3_MAX_UPLOAD_MB", "")
	cfg := ConfigFromEnv()
	if cfg.Configured() {
		t.Fatal("empty env should not be configured")
	}
	if cfg.Region != "us-east-1" || cfg.Bucket != "kaizengo" {
		t.Fatalf("defaults = %+v", cfg)
	}
	if cfg.MaxUploadBytes != DefaultMaxUploadBytes || cfg.MaxUploadMB() != 100 {
		t.Fatalf("max upload = %d (%d MB)", cfg.MaxUploadBytes, cfg.MaxUploadMB())
	}
}

func TestConfigFromEnvValues(t *testing.T) {
	t.Setenv("KaizenGo_S3_ENDPOINT", "http://localhost:8333")
	t.Setenv("KaizenGo_S3_REGION", "eu-central-1")
	t.Setenv("KaizenGo_S3_BUCKET", "files")
	t.Setenv("KaizenGo_S3_ACCESS_KEY", "key")
	t.Setenv("KaizenGo_S3_SECRET_KEY", "secret")
	t.Setenv("KaizenGo_S3_PREFIX", "kaizen")
	t.Setenv("KaizenGo_S3_MAX_UPLOAD_MB", "12")
	cfg := ConfigFromEnv()
	if !cfg.Configured() {
		t.Fatal("expected configured")
	}
	if cfg.Bucket != "files" || cfg.Region != "eu-central-1" || cfg.KeyPrefix != "kaizen" {
		t.Fatalf("cfg = %+v", cfg)
	}
	if cfg.MaxUploadBytes != 12<<20 || cfg.MaxUploadMB() != 12 {
		t.Fatalf("max upload = %d", cfg.MaxUploadBytes)
	}
}

func TestNormalizeVisibility(t *testing.T) {
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"", VisibilityPrivate, true},
		{"private", VisibilityPrivate, true},
		{"PUBLIC", VisibilityPublic, true},
		{"shared", "", false},
	} {
		got, err := NormalizeVisibility(tc.in)
		if (err == nil) != tc.ok || got != tc.want {
			t.Fatalf("NormalizeVisibility(%q) = %q, %v; want %q, ok=%v", tc.in, got, err, tc.want, tc.ok)
		}
	}
}

func TestURLHelpers(t *testing.T) {
	if FileURL("abc") != "/api/storage/files/abc" {
		t.Fatal(FileURL("abc"))
	}
	if PublicURL("abc") != "/api/storage/public/abc" {
		t.Fatal(PublicURL("abc"))
	}
}
