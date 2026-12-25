package history

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/platform/postgres"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	schema    = "kaizengo"
	table     = "record_history"
	indexName = "record_history_record_idx"

	defaultListLimit = 200
	maxListLimit     = 500
)

// Action values stored for each history entry.
const (
	ActionCreate = "create"
	ActionUpdate = "update"
	ActionDelete = "delete"
)

// Change is one field-level change recorded for an entry. Values are JSON
// scalars/arrays/objects; nil represents a field that was unset.
type Change struct {
	Field string `json:"field"`
	From  any    `json:"from"`
	To    any    `json:"to"`
}

// Entry is one recorded model mutation.
type Entry struct {
	ID              string
	OrgID           string
	App             string
	Model           string
	RecordID        string
	Action          string
	ActorID         string
	Changes         []Change
	Reason          string
	ReasonUpdatedAt *time.Time
	CreatedAt       time.Time
	// Related* describe a one-level child record change propagated to this
	// parent record's history (empty for direct changes to this record).
	RelatedApp      string
	RelatedModel    string
	RelatedRecordID string
	RelatedLabel    string
}

// Execer is the subset of pool/transaction used to append history rows.
type Execer interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

var ensuredPools sync.Map

func tableName() string {
	return schema + "." + table
}

// EnsureBootstrap creates the platform record_history table if missing.
func EnsureBootstrap(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return fmt.Errorf("postgres pool is nil")
	}
	if _, ok := ensuredPools.Load(pool); ok {
		return nil
	}

	_, err := pool.Exec(ctx, fmt.Sprintf(`
		CREATE SCHEMA IF NOT EXISTS %s;
		CREATE TABLE IF NOT EXISTS %s (
			id UUID PRIMARY KEY,
			org_id TEXT NOT NULL,
			app TEXT NOT NULL,
			model TEXT NOT NULL,
			record_id TEXT NOT NULL,
			action TEXT NOT NULL,
			actor_id TEXT NOT NULL DEFAULT '',
			changes JSONB NOT NULL DEFAULT '[]'::jsonb,
			reason TEXT NOT NULL DEFAULT '',
			reason_updated_at TIMESTAMPTZ,
			related_app TEXT NOT NULL DEFAULT '',
			related_model TEXT NOT NULL DEFAULT '',
			related_record_id TEXT NOT NULL DEFAULT '',
			related_label TEXT NOT NULL DEFAULT '',
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		);
		ALTER TABLE %s ADD COLUMN IF NOT EXISTS related_app TEXT NOT NULL DEFAULT '';
		ALTER TABLE %s ADD COLUMN IF NOT EXISTS related_model TEXT NOT NULL DEFAULT '';
		ALTER TABLE %s ADD COLUMN IF NOT EXISTS related_record_id TEXT NOT NULL DEFAULT '';
		ALTER TABLE %s ADD COLUMN IF NOT EXISTS related_label TEXT NOT NULL DEFAULT '';
		CREATE INDEX IF NOT EXISTS %s ON %s (org_id, app, model, record_id, created_at DESC)
	`, schema, tableName(), tableName(), tableName(), tableName(), tableName(), indexName, tableName()))
	if err != nil {
		return fmt.Errorf("record_history bootstrap: %w", err)
	}

	ensuredPools.Store(pool, struct{}{})
	return nil
}

func poolFrom(ctx context.Context) (*pgxpool.Pool, error) {
	db, ok := postgres.FromContext(ctx)
	if !ok || db == nil {
		return nil, fmt.Errorf("postgres not available")
	}
	pool := db.Pool()
	if pool == nil {
		return nil, fmt.Errorf("postgres pool not available")
	}
	return pool, nil
}

const selectColumns = `id, org_id, app, model, record_id, action, actor_id, changes, reason, reason_updated_at, related_app, related_model, related_record_id, related_label, created_at`

// Record appends one history row using q (the pool or a transaction).
func Record(ctx context.Context, q Execer, in Entry) (Entry, error) {
	if q == nil {
		return Entry{}, fmt.Errorf("history: writer required")
	}
	entry := in
	if strings.TrimSpace(entry.ID) == "" {
		entry.ID = uuid.NewString()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}
	if entry.Changes == nil {
		entry.Changes = []Change{}
	}
	rawChanges, err := json.Marshal(entry.Changes)
	if err != nil {
		return Entry{}, fmt.Errorf("history: encode changes: %w", err)
	}

	_, err = q.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s (
			id, org_id, app, model, record_id, action, actor_id, changes, reason,
			related_app, related_model, related_record_id, related_label, created_at
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14)
	`, tableName()),
		entry.ID, entry.OrgID, entry.App, entry.Model, entry.RecordID,
		entry.Action, entry.ActorID, string(rawChanges), entry.Reason,
		entry.RelatedApp, entry.RelatedModel, entry.RelatedRecordID, entry.RelatedLabel,
		entry.CreatedAt,
	)
	if err != nil {
		return Entry{}, fmt.Errorf("history: insert: %w", err)
	}
	return entry, nil
}

// List returns a model record's history, newest first.
func List(ctx context.Context, orgID, app, model, recordID string, limit int) ([]Entry, error) {
	pool, err := poolFrom(ctx)
	if err != nil {
		return nil, err
	}
	if err := EnsureBootstrap(ctx, pool); err != nil {
		return nil, err
	}
	app = strings.TrimSpace(app)
	model = strings.TrimSpace(model)
	recordID = strings.TrimSpace(recordID)
	if app == "" || model == "" || recordID == "" {
		return nil, fmt.Errorf("history: app, model and recordId are required")
	}
	if limit <= 0 {
		limit = defaultListLimit
	}
	if limit > maxListLimit {
		limit = maxListLimit
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT %s FROM %s
		WHERE org_id = $1 AND app = $2 AND model = $3 AND record_id = $4
		ORDER BY created_at DESC, id DESC
		LIMIT $5
	`, selectColumns, tableName()), orgID, app, model, recordID, limit)
	if err != nil {
		return nil, fmt.Errorf("history: list: %w", err)
	}
	defer rows.Close()

	out := []Entry{}
	for rows.Next() {
		entry, err := scanEntry(rows)
		if err != nil {
			return nil, fmt.Errorf("history: scan: %w", err)
		}
		out = append(out, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("history: rows: %w", err)
	}
	return out, nil
}

// UpdateReason edits the optional reason on an entry, only for the user who
// performed the recorded action.
func UpdateReason(ctx context.Context, orgID, id, actorID, reason string) (Entry, error) {
	pool, err := poolFrom(ctx)
	if err != nil {
		return Entry{}, err
	}
	if err := EnsureBootstrap(ctx, pool); err != nil {
		return Entry{}, err
	}
	id = strings.TrimSpace(id)
	actorID = strings.TrimSpace(actorID)
	reason = strings.TrimSpace(reason)
	if id == "" {
		return Entry{}, fmt.Errorf("history: id is required")
	}
	if actorID == "" {
		return Entry{}, fmt.Errorf("history: only the user who performed this action can edit its reason")
	}

	row := pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s
		SET reason = $1, reason_updated_at = now()
		WHERE id = $2 AND org_id = $3 AND actor_id = $4
		RETURNING %s
	`, tableName(), selectColumns), reason, id, orgID, actorID)
	entry, err := scanEntry(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Entry{}, fmt.Errorf("history entry not found or only its actor can edit the reason")
	}
	if err != nil {
		return Entry{}, fmt.Errorf("history: update reason: %w", err)
	}
	return entry, nil
}

type scanner interface {
	Scan(dest ...any) error
}

func scanEntry(row scanner) (Entry, error) {
	var entry Entry
	var rawChanges []byte
	err := row.Scan(
		&entry.ID, &entry.OrgID, &entry.App, &entry.Model, &entry.RecordID,
		&entry.Action, &entry.ActorID, &rawChanges, &entry.Reason,
		&entry.ReasonUpdatedAt, &entry.RelatedApp, &entry.RelatedModel,
		&entry.RelatedRecordID, &entry.RelatedLabel, &entry.CreatedAt,
	)
	if err != nil {
		return Entry{}, err
	}
	entry.Changes = []Change{}
	if len(rawChanges) > 0 {
		if err := json.Unmarshal(rawChanges, &entry.Changes); err != nil {
			return Entry{}, fmt.Errorf("decode changes: %w", err)
		}
	}
	if entry.Changes == nil {
		entry.Changes = []Change{}
	}
	return entry, nil
}
