package sequence

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var ensureMu sync.Mutex

// Querier is the subset of pool/transaction used by sequence counters.
type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Next returns the next formatted document number for key within orgID.
// prefix is prepended verbatim; padding zero-fills the numeric suffix (default 5).
// Callers that need allocation to survive a business rollback must pass an
// independent pool rather than that transaction; document numbers may have gaps.
func Next(ctx context.Context, pool Querier, orgID, key, prefix string, padding int) (string, error) {
	if pool == nil {
		return "", fmt.Errorf("sequence: pool required")
	}
	key = strings.TrimSpace(key)
	if key == "" {
		return "", fmt.Errorf("sequence: key required")
	}
	if padding <= 0 {
		padding = 5
	}
	orgID = strings.TrimSpace(orgID)
	if err := ensure(ctx, pool); err != nil {
		return "", err
	}
	var n int64
	err := pool.QueryRow(ctx, `
		INSERT INTO kaizengo.sequence_counter (org_id, seq_key, next_val)
		VALUES ($1, $2, 1)
		ON CONFLICT (org_id, seq_key)
		DO UPDATE SET next_val = kaizengo.sequence_counter.next_val + 1
		RETURNING next_val`, orgID, key).Scan(&n)
	if err != nil {
		return "", err
	}
	num := strconv.FormatInt(n, 10)
	if padding > 0 && len(num) < padding {
		num = strings.Repeat("0", padding-len(num)) + num
	}
	return strings.TrimSpace(prefix) + num, nil
}

func ensure(ctx context.Context, pool Querier) error {
	ensureMu.Lock()
	defer ensureMu.Unlock()
	_, err := pool.Exec(ctx, `
		CREATE SCHEMA IF NOT EXISTS kaizengo;
		CREATE TABLE IF NOT EXISTS kaizengo.sequence_counter (
			org_id TEXT NOT NULL DEFAULT '',
			seq_key TEXT NOT NULL,
			next_val BIGINT NOT NULL DEFAULT 1,
			PRIMARY KEY (org_id, seq_key)
		)`)
	return err
}
