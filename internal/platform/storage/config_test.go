package storage

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func clearS3Env(t *testing.T) {
	t.Helper()
	for _, key := range []string{
		"KaizenGo_S3_ENDPOINT", "KaizenGo_S3_REGION", "KaizenGo_S3_BUCKET",
		"KaizenGo_S3_ACCESS_KEY", "KaizenGo_S3_SECRET_KEY", "KaizenGo_S3_PREFIX",
		"KaizenGo_S3_MAX_UPLOAD_MB",
	} {
		t.Setenv(key, "")
	}
}

func TestLoadConfigUsesStoredSettings(t *testing.T) {
	clearS3Env(t)
	path := filepath.Join(t.TempDir(), "storage.json")
	t.Setenv("KaizenGo_S3_CONFIG", path)

	if cfg := LoadConfig(); cfg.Configured() {
		t.Fatalf("empty config should not be configured: %+v", cfg)
	}

	access := "my-access-key"
	secret := "my-secret-key"
	snap, err := UpdateSettings(SettingsPatch{
		Endpoint:    "http://localhost:8333/",
		Region:      "eu-central-1",
		Bucket:      "files",
		KeyPrefix:   "/kaizen/",
		MaxUploadMB: 25,
		AccessKey:   &access,
		SecretKey:   &secret,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !snap.Configured || snap.Endpoint != "http://localhost:8333" || snap.Bucket != "files" ||
		snap.Region != "eu-central-1" || snap.KeyPrefix != "kaizen" || snap.MaxUploadMB != 25 {
		t.Fatalf("snapshot = %+v", snap)
	}
	if !snap.HasAccessKey || !snap.HasSecretKey ||
		!strings.HasSuffix(snap.AccessKeyHint, "key") || !strings.HasSuffix(snap.SecretKeyHint, "key") {
		t.Fatalf("secret hints = %+v", snap)
	}
	if strings.Contains(snap.AccessKeyHint, "my-access") || strings.Contains(snap.SecretKeyHint, "my-secret") {
		t.Fatalf("secret leaked in hints: %+v", snap)
	}
	cfg := LoadConfig()
	if !cfg.Configured() || cfg.Endpoint != "http://localhost:8333" || cfg.AccessKey != access || cfg.SecretKey != secret {
		t.Fatalf("loaded cfg = %+v", cfg)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("settings file mode = %o, want 600", info.Mode().Perm())
	}

	// Clearing a stored secret must override env fallback with an explicit empty value.
	t.Setenv("KaizenGo_S3_SECRET_KEY", "env-secret")
	cleared, err := UpdateSettings(SettingsPatch{
		Endpoint:       "http://localhost:8333",
		Region:         "us-east-1",
		Bucket:         "files",
		MaxUploadMB:    100,
		ClearSecretKey: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Configured || cleared.HasSecretKey {
		t.Fatalf("cleared snapshot = %+v", cleared)
	}
	if LoadConfig().SecretKey != "" {
		t.Fatalf("cleared secret should override env fallback, got %q", LoadConfig().SecretKey)
	}
}

func TestPreviewSettingsDoesNotPersist(t *testing.T) {
	clearS3Env(t)
	path := filepath.Join(t.TempDir(), "storage.json")
	t.Setenv("KaizenGo_S3_CONFIG", path)

	access, secret := "access", "secret"
	if _, err := UpdateSettings(SettingsPatch{
		Endpoint: "http://localhost:8333", Region: "us-east-1", Bucket: "files",
		MaxUploadMB: 100, AccessKey: &access, SecretKey: &secret,
	}); err != nil {
		t.Fatal(err)
	}

	preview, err := PreviewSettings(SettingsPatch{
		Endpoint: "http://localhost:9000/", Region: "eu-west-1", Bucket: "draft",
		KeyPrefix: "/tmp/", MaxUploadMB: 50,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !preview.Configured() || preview.Endpoint != "http://localhost:9000" ||
		preview.Region != "eu-west-1" || preview.Bucket != "draft" ||
		preview.KeyPrefix != "tmp" || preview.MaxUploadMB() != 50 ||
		preview.AccessKey != access || preview.SecretKey != secret {
		t.Fatalf("preview = %+v", preview)
	}
	loaded := LoadConfig()
	if loaded.Endpoint != "http://localhost:8333" || loaded.Bucket != "files" || loaded.MaxUploadMB() != 100 {
		t.Fatalf("preview persisted changes: %+v", loaded)
	}

	cleared, err := PreviewSettings(SettingsPatch{
		Endpoint: "http://localhost:8333", Bucket: "files", MaxUploadMB: 100, ClearSecretKey: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Configured() || LoadConfig().SecretKey != secret {
		t.Fatalf("preview clear leaked to stored config: preview=%+v loaded=%+v", cleared, LoadConfig())
	}
}

func TestUpdateSettingsValidation(t *testing.T) {
	clearS3Env(t)
	path := filepath.Join(t.TempDir(), "storage.json")
	t.Setenv("KaizenGo_S3_CONFIG", path)

	if _, err := UpdateSettings(SettingsPatch{Endpoint: "ftp://example.com"}); err == nil {
		t.Fatal("expected invalid endpoint error")
	}
	if _, err := UpdateSettings(SettingsPatch{Endpoint: "http://localhost:8333", MaxUploadMB: -1}); err == nil {
		t.Fatal("expected invalid max upload error")
	}
}
