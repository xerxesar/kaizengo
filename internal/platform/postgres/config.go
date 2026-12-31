package postgres

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	DefaultMaxConns          = 8
	DefaultMinConns          = 0
	DefaultMaxConnLifetime   = time.Hour
	DefaultMaxConnIdleTime   = 30 * time.Minute
	DefaultHealthCheckPeriod = time.Minute
	DefaultConnectTimeout    = 5 * time.Second
	DefaultApplicationName   = "kaizengo"

	envPoolMaxConns        = "KaizenGo_POSTGRES_POOL_MAX_CONNS"
	envPoolMinConns        = "KaizenGo_POSTGRES_POOL_MIN_CONNS"
	envPoolMaxConnLifetime = "KaizenGo_POSTGRES_POOL_MAX_CONN_LIFETIME"
	envPoolMaxConnIdleTime = "KaizenGo_POSTGRES_POOL_MAX_CONN_IDLE_TIME"
	envPoolHealthCheck     = "KaizenGo_POSTGRES_POOL_HEALTH_CHECK_PERIOD"
	envConnectTimeout      = "KaizenGo_POSTGRES_CONNECT_TIMEOUT"
	envApplicationName     = "KaizenGo_POSTGRES_APPLICATION_NAME"
	envStatementTimeout    = "KaizenGo_POSTGRES_STATEMENT_TIMEOUT"
	envIdleTxTimeout       = "KaizenGo_POSTGRES_IDLE_TX_TIMEOUT"
)

// ParsePoolConfig parses dsn and applies the platform's connection-pool limits.
// Explicit DSN pool parameters are preserved; environment variables override
// the DSN; otherwise KaizenGo defaults apply.
func ParsePoolConfig(dsn string) (*pgxpool.Config, error) {
	if strings.TrimSpace(dsn) == "" {
		return nil, fmt.Errorf("postgres DSN not set (KaizenGo_POSTGRES_DSN)")
	}
	raw, err := pgx.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse postgres DSN: %w", err)
	}
	explicit := func(key string) bool {
		_, ok := raw.RuntimeParams[key]
		return ok
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse postgres pool config: %w", err)
	}

	maxConns, ok, err := envInt32(envPoolMaxConns, 1)
	if err != nil {
		return nil, err
	}
	if ok {
		cfg.MaxConns = maxConns
	} else if !explicit("pool_max_conns") {
		cfg.MaxConns = DefaultMaxConns
	}

	minConns, ok, err := envInt32(envPoolMinConns, 0)
	if err != nil {
		return nil, err
	}
	if ok {
		cfg.MinConns = minConns
	} else if !explicit("pool_min_conns") {
		cfg.MinConns = DefaultMinConns
	}
	if cfg.MinConns > cfg.MaxConns {
		return nil, fmt.Errorf("%s (%d) must not exceed max connections (%d)", envPoolMinConns, cfg.MinConns, cfg.MaxConns)
	}

	if d, ok, err := envDuration(envPoolMaxConnLifetime, false); err != nil {
		return nil, err
	} else if ok {
		cfg.MaxConnLifetime = d
	} else if !explicit("pool_max_conn_lifetime") {
		cfg.MaxConnLifetime = DefaultMaxConnLifetime
	}

	if d, ok, err := envDuration(envPoolMaxConnIdleTime, false); err != nil {
		return nil, err
	} else if ok {
		cfg.MaxConnIdleTime = d
	} else if !explicit("pool_max_conn_idle_time") {
		cfg.MaxConnIdleTime = DefaultMaxConnIdleTime
	}

	if d, ok, err := envDuration(envPoolHealthCheck, false); err != nil {
		return nil, err
	} else if ok {
		cfg.HealthCheckPeriod = d
	} else if !explicit("pool_health_check_period") {
		cfg.HealthCheckPeriod = DefaultHealthCheckPeriod
	}

	if d, ok, err := envDuration(envConnectTimeout, false); err != nil {
		return nil, err
	} else if ok {
		cfg.ConnConfig.ConnectTimeout = d
	} else if cfg.ConnConfig.ConnectTimeout <= 0 {
		cfg.ConnConfig.ConnectTimeout = DefaultConnectTimeout
	}

	appNameEnv := strings.TrimSpace(os.Getenv(envApplicationName))
	if appNameEnv != "" {
		setRuntimeParam(cfg, "application_name", appNameEnv)
	} else if _, exists := cfg.ConnConfig.RuntimeParams["application_name"]; !exists {
		setRuntimeParam(cfg, "application_name", DefaultApplicationName)
	}

	if d, ok, err := envDuration(envStatementTimeout, true); err != nil {
		return nil, err
	} else if ok {
		setRuntimeParam(cfg, "statement_timeout", strconv.FormatInt(d.Milliseconds(), 10))
	}
	if d, ok, err := envDuration(envIdleTxTimeout, true); err != nil {
		return nil, err
	} else if ok {
		setRuntimeParam(cfg, "idle_in_transaction_session_timeout", strconv.FormatInt(d.Milliseconds(), 10))
	}

	return cfg, nil
}

func setRuntimeParam(cfg *pgxpool.Config, key, value string) {
	if cfg.ConnConfig.RuntimeParams == nil {
		cfg.ConnConfig.RuntimeParams = map[string]string{}
	}
	cfg.ConnConfig.RuntimeParams[key] = value
}

func envInt32(name string, min int64) (int32, bool, error) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return 0, false, nil
	}
	n, err := strconv.ParseInt(raw, 10, 32)
	if err != nil || n < min {
		return 0, false, fmt.Errorf("%s must be an integer >= %d", name, min)
	}
	return int32(n), true, nil
}

func envDuration(name string, allowZero bool) (time.Duration, bool, error) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return 0, false, nil
	}
	d, err := time.ParseDuration(raw)
	if err != nil {
		return 0, false, fmt.Errorf("%s must be a duration (for example 30s, 5m, 1h)", name)
	}
	if d < 0 || (!allowZero && d == 0) {
		if allowZero {
			return 0, false, fmt.Errorf("%s must not be negative", name)
		}
		return 0, false, fmt.Errorf("%s must be greater than zero", name)
	}
	return d, true, nil
}
