package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const defaultMaxUploadMB = int(DefaultMaxUploadBytes >> 20)

const maxUploadLimitMB = 10240

// SettingsSnapshot is the effective storage configuration exposed to the
// settings UI. Secrets are never returned; only presence and last-4 hints.
type SettingsSnapshot struct {
	Endpoint      string
	Region        string
	Bucket        string
	KeyPrefix     string
	MaxUploadMB   int
	HasAccessKey  bool
	AccessKeyHint string
	HasSecretKey  bool
	SecretKeyHint string
	Configured    bool
	MissingReason string
}

// SettingsPatch updates the persisted storage settings. AccessKey/SecretKey
// nil keeps the existing stored override; Clear flags explicitly clear it.
type SettingsPatch struct {
	Endpoint       string
	Region         string
	Bucket         string
	KeyPrefix      string
	MaxUploadMB    int
	AccessKey      *string
	SecretKey      *string
	ClearAccessKey bool
	ClearSecretKey bool
}

type storedSettings struct {
	Endpoint    string  `json:"endpoint,omitempty"`
	Region      string  `json:"region,omitempty"`
	Bucket      string  `json:"bucket,omitempty"`
	KeyPrefix   string  `json:"keyPrefix,omitempty"`
	AccessKey   *string `json:"accessKey,omitempty"`
	SecretKey   *string `json:"secretKey,omitempty"`
	MaxUploadMB int     `json:"maxUploadMB,omitempty"`
}

var settingsMu sync.RWMutex

func settingsConfigPath() string {
	if p := strings.TrimSpace(os.Getenv("KaizenGo_S3_CONFIG")); p != "" {
		return p
	}
	return filepath.Join(".kaizengo", "storage.json")
}

func readStoredLocked() (storedSettings, error) {
	var st storedSettings
	raw, err := os.ReadFile(settingsConfigPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return st, nil
		}
		return st, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return st, nil
	}
	if err := json.Unmarshal(raw, &st); err != nil {
		return st, fmt.Errorf("read storage settings: %w", err)
	}
	return st, nil
}

func writeStoredLocked(st storedSettings) error {
	path := settingsConfigPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

func configFromStored(stored storedSettings) Config {
	cfg := ConfigFromEnv()
	if v := strings.TrimSpace(stored.Endpoint); v != "" {
		cfg.Endpoint = v
	}
	if v := strings.TrimSpace(stored.Region); v != "" {
		cfg.Region = v
	}
	if v := strings.TrimSpace(stored.Bucket); v != "" {
		cfg.Bucket = v
	}
	if v := strings.Trim(strings.TrimSpace(stored.KeyPrefix), "/"); v != "" {
		cfg.KeyPrefix = v
	}
	if stored.AccessKey != nil {
		cfg.AccessKey = strings.TrimSpace(*stored.AccessKey)
	}
	if stored.SecretKey != nil {
		cfg.SecretKey = strings.TrimSpace(*stored.SecretKey)
	}
	if stored.MaxUploadMB > 0 {
		cfg.MaxUploadBytes = int64(stored.MaxUploadMB) << 20
	}
	if cfg.Region == "" {
		cfg.Region = "us-east-1"
	}
	if cfg.Bucket == "" {
		cfg.Bucket = "kaizengo"
	}
	return cfg
}

// LoadConfig resolves the effective storage configuration from KaizenGo_S3_*
// environment variables overlaid with the persisted settings file (Settings →
// Storage). Persisted values take precedence where set.
func LoadConfig() Config {
	settingsMu.RLock()
	stored, _ := readStoredLocked()
	settingsMu.RUnlock()
	return configFromStored(stored)
}

func applySettingsPatch(stored storedSettings, patch SettingsPatch) (storedSettings, error) {
	endpoint := strings.TrimRight(strings.TrimSpace(patch.Endpoint), "/")
	if endpoint != "" {
		u, err := url.Parse(endpoint)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return storedSettings{}, fmt.Errorf("endpoint must be an absolute http(s) URL")
		}
	}
	bucket := strings.TrimSpace(patch.Bucket)
	maxUploadMB := patch.MaxUploadMB
	if maxUploadMB == 0 {
		maxUploadMB = defaultMaxUploadMB
	}
	if maxUploadMB < 1 || maxUploadMB > maxUploadLimitMB {
		return storedSettings{}, fmt.Errorf("max upload must be between 1 and %d MB", maxUploadLimitMB)
	}
	keyPrefix := strings.Trim(strings.TrimSpace(patch.KeyPrefix), "/")

	stored.Endpoint = endpoint
	stored.Region = strings.TrimSpace(patch.Region)
	stored.Bucket = bucket
	stored.KeyPrefix = keyPrefix
	stored.MaxUploadMB = maxUploadMB
	if patch.ClearAccessKey {
		empty := ""
		stored.AccessKey = &empty
	} else if patch.AccessKey != nil {
		if key := strings.TrimSpace(*patch.AccessKey); key != "" {
			stored.AccessKey = &key
		}
	}
	if patch.ClearSecretKey {
		empty := ""
		stored.SecretKey = &empty
	} else if patch.SecretKey != nil {
		if key := strings.TrimSpace(*patch.SecretKey); key != "" {
			stored.SecretKey = &key
		}
	}
	return stored, nil
}

// PreviewSettings applies a settings patch in memory without persisting it and
// returns the resulting effective config. Used by the connection test.
func PreviewSettings(patch SettingsPatch) (Config, error) {
	settingsMu.RLock()
	stored, err := readStoredLocked()
	settingsMu.RUnlock()
	if err != nil {
		return Config{}, err
	}
	stored, err = applySettingsPatch(stored, patch)
	if err != nil {
		return Config{}, err
	}
	return configFromStored(stored), nil
}

// MissingReason explains which backend fields are not configured yet.
func (c Config) MissingReason() string {
	missing := make([]string, 0, 4)
	if strings.TrimSpace(c.Endpoint) == "" {
		missing = append(missing, "endpoint")
	}
	if strings.TrimSpace(c.Bucket) == "" {
		missing = append(missing, "bucket")
	}
	if strings.TrimSpace(c.AccessKey) == "" {
		missing = append(missing, "access key")
	}
	if strings.TrimSpace(c.SecretKey) == "" {
		missing = append(missing, "secret key")
	}
	if len(missing) == 0 {
		return ""
	}
	return "Missing " + strings.Join(missing, ", ") + ". Configure it in Settings → Storage or with KaizenGo_S3_* environment variables."
}

func secretHint(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	if len(value) <= 4 {
		return "••••"
	}
	return "••••" + value[len(value)-4:]
}

// Snapshot returns the effective storage settings with secrets masked.
func Snapshot() SettingsSnapshot {
	cfg := LoadConfig()
	return SettingsSnapshot{
		Endpoint:      cfg.Endpoint,
		Region:        cfg.Region,
		Bucket:        cfg.Bucket,
		KeyPrefix:     cfg.KeyPrefix,
		MaxUploadMB:   cfg.MaxUploadMB(),
		HasAccessKey:  strings.TrimSpace(cfg.AccessKey) != "",
		AccessKeyHint: secretHint(cfg.AccessKey),
		HasSecretKey:  strings.TrimSpace(cfg.SecretKey) != "",
		SecretKeyHint: secretHint(cfg.SecretKey),
		Configured:    cfg.Configured(),
		MissingReason: cfg.MissingReason(),
	}
}

// UpdateSettings validates and persists storage settings, then returns the
// effective snapshot. The settings file is written with 0600 permissions.
func UpdateSettings(patch SettingsPatch) (SettingsSnapshot, error) {
	settingsMu.Lock()
	stored, err := readStoredLocked()
	if err != nil {
		settingsMu.Unlock()
		return SettingsSnapshot{}, err
	}
	stored, err = applySettingsPatch(stored, patch)
	if err != nil {
		settingsMu.Unlock()
		return SettingsSnapshot{}, err
	}
	writeErr := writeStoredLocked(stored)
	settingsMu.Unlock()
	if writeErr != nil {
		return SettingsSnapshot{}, writeErr
	}
	return Snapshot(), nil
}
