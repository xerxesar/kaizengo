package config

import (
	"os"
	"path/filepath"
	"strings"
	"time"
)

func PostgresDSN() string {
	return os.Getenv("KaizenGo_POSTGRES_DSN")
}

// PlatformBuildTimeout bounds building one database platform (schema setup,
// migrations, app wiring) independently of the request that triggered it.
func PlatformBuildTimeout() time.Duration {
	const fallback = 2 * time.Minute
	raw := strings.TrimSpace(os.Getenv("KaizenGo_PLATFORM_BUILD_TIMEOUT"))
	if raw == "" {
		return fallback
	}
	d, err := time.ParseDuration(raw)
	if err != nil || d <= 0 {
		return fallback
	}
	return d
}

func MongoURI() string {
	return os.Getenv("KaizenGo_MONGO_URI")
}

// DatabasesConfigPath returns the path to the file-backed DB catalog.
func DatabasesConfigPath() string {
	if p := strings.TrimSpace(os.Getenv("KaizenGo_DATABASES_CONFIG")); p != "" {
		return p
	}
	return filepath.Join(".kaizengo", "databases.json")
}
