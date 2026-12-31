package postgres

import (
	"testing"
	"time"
)

func TestParsePoolConfigDefaults(t *testing.T) {
	cfg, err := ParsePoolConfig("postgres://u:p@localhost:6432/main?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxConns != DefaultMaxConns {
		t.Fatalf("MaxConns = %d, want %d", cfg.MaxConns, DefaultMaxConns)
	}
	if cfg.MinConns != DefaultMinConns {
		t.Fatalf("MinConns = %d, want %d", cfg.MinConns, DefaultMinConns)
	}
	if cfg.MaxConnLifetime != DefaultMaxConnLifetime {
		t.Fatalf("MaxConnLifetime = %s, want %s", cfg.MaxConnLifetime, DefaultMaxConnLifetime)
	}
	if cfg.MaxConnIdleTime != DefaultMaxConnIdleTime {
		t.Fatalf("MaxConnIdleTime = %s, want %s", cfg.MaxConnIdleTime, DefaultMaxConnIdleTime)
	}
	if cfg.HealthCheckPeriod != DefaultHealthCheckPeriod {
		t.Fatalf("HealthCheckPeriod = %s, want %s", cfg.HealthCheckPeriod, DefaultHealthCheckPeriod)
	}
	if cfg.ConnConfig.ConnectTimeout != DefaultConnectTimeout {
		t.Fatalf("ConnectTimeout = %s, want %s", cfg.ConnConfig.ConnectTimeout, DefaultConnectTimeout)
	}
	if got := cfg.ConnConfig.RuntimeParams["application_name"]; got != DefaultApplicationName {
		t.Fatalf("application_name = %q, want %q", got, DefaultApplicationName)
	}
	if cfg.MaxConns >= 16 {
		t.Fatalf("default pool must not inherit NumCPU-sized MaxConns: %d", cfg.MaxConns)
	}
}

func TestParsePoolConfigHonorsDSNAndEnv(t *testing.T) {
	dsn := "postgres://u:p@localhost:6432/main?sslmode=disable&pool_max_conns=3&pool_max_conn_idle_time=2m&application_name=custom"
	cfg, err := ParsePoolConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxConns != 3 || cfg.MaxConnIdleTime != 2*time.Minute {
		t.Fatalf("DSN pool params not preserved: max=%d idle=%s", cfg.MaxConns, cfg.MaxConnIdleTime)
	}
	if got := cfg.ConnConfig.RuntimeParams["application_name"]; got != "custom" {
		t.Fatalf("DSN application_name = %q", got)
	}

	t.Setenv("KaizenGo_POSTGRES_POOL_MAX_CONNS", "5")
	t.Setenv("KaizenGo_POSTGRES_POOL_MIN_CONNS", "2")
	t.Setenv("KaizenGo_POSTGRES_POOL_MAX_CONN_LIFETIME", "2h")
	t.Setenv("KaizenGo_POSTGRES_POOL_MAX_CONN_IDLE_TIME", "5m")
	t.Setenv("KaizenGo_POSTGRES_POOL_HEALTH_CHECK_PERIOD", "30s")
	t.Setenv("KaizenGo_POSTGRES_CONNECT_TIMEOUT", "3s")
	t.Setenv("KaizenGo_POSTGRES_APPLICATION_NAME", "kaizengo-test")
	t.Setenv("KaizenGo_POSTGRES_STATEMENT_TIMEOUT", "45s")
	t.Setenv("KaizenGo_POSTGRES_IDLE_TX_TIMEOUT", "2m")
	cfg, err = ParsePoolConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MaxConns != 5 || cfg.MinConns != 2 {
		t.Fatalf("env max/min not applied: %d/%d", cfg.MaxConns, cfg.MinConns)
	}
	if cfg.MaxConnLifetime != 2*time.Hour || cfg.MaxConnIdleTime != 5*time.Minute {
		t.Fatalf("env lifetimes not applied: %s/%s", cfg.MaxConnLifetime, cfg.MaxConnIdleTime)
	}
	if cfg.HealthCheckPeriod != 30*time.Second || cfg.ConnConfig.ConnectTimeout != 3*time.Second {
		t.Fatalf("env timings not applied: %s/%s", cfg.HealthCheckPeriod, cfg.ConnConfig.ConnectTimeout)
	}
	params := cfg.ConnConfig.RuntimeParams
	if params["application_name"] != "kaizengo-test" {
		t.Fatalf("application_name = %q", params["application_name"])
	}
	if params["statement_timeout"] != "45000" {
		t.Fatalf("statement_timeout = %q", params["statement_timeout"])
	}
	if params["idle_in_transaction_session_timeout"] != "120000" {
		t.Fatalf("idle_in_transaction_session_timeout = %q", params["idle_in_transaction_session_timeout"])
	}
}

func TestParsePoolConfigRejectsInvalidValues(t *testing.T) {
	dsn := "postgres://u:p@localhost:6432/main?sslmode=disable"
	for _, tc := range []struct {
		name string
		env  map[string]string
	}{
		{"max zero", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONNS": "0"}},
		{"max garbage", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONNS": "many"}},
		{"min exceeds max", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONNS": "2", "KaizenGo_POSTGRES_POOL_MIN_CONNS": "3"}},
		{"bad duration", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONN_LIFETIME": "soon"}},
		{"zero lifetime", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONN_LIFETIME": "0s"}},
		{"zero idle time", map[string]string{"KaizenGo_POSTGRES_POOL_MAX_CONN_IDLE_TIME": "0s"}},
		{"negative timeout", map[string]string{"KaizenGo_POSTGRES_STATEMENT_TIMEOUT": "-1s"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for key, value := range tc.env {
				t.Setenv(key, value)
			}
			if _, err := ParsePoolConfig(dsn); err == nil {
				t.Fatal("expected error")
			}
		})
	}
}

func TestParsePoolConfigRequiresDSN(t *testing.T) {
	if _, err := ParsePoolConfig(" "); err == nil {
		t.Fatal("expected error")
	}
}
