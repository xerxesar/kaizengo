package workflow

import (
	"fmt"

	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/postgres"

	"github.com/jackc/pgx/v5/pgxpool"
)

func poolFromHost(host *module.Host) (*pgxpool.Pool, error) {
	db, err := postgres.FromHost(host)
	if err != nil {
		return nil, err
	}
	pool := db.Pool()
	if pool == nil {
		return nil, fmt.Errorf("postgres pool is nil")
	}
	return pool, nil
}
