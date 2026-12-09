package job

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PGStore keeps schedules and runs in the platform schema.
type PGStore struct {
	pool *pgxpool.Pool
}

func OpenStore(ctx context.Context, pool *pgxpool.Pool) (*PGStore, error) {
	if pool == nil {
		return nil, fmt.Errorf("postgres pool is nil")
	}
	s := &PGStore{pool: pool}
	if err := s.ensure(ctx); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *PGStore) ensure(ctx context.Context) error {
	stmts := []string{
		`CREATE SCHEMA IF NOT EXISTS kaizengo`,
		`CREATE TABLE IF NOT EXISTS kaizengo.job_schedule (
			app TEXT NOT NULL,
			job TEXT NOT NULL,
			org_id TEXT NOT NULL,
			workflow_run_id TEXT NOT NULL DEFAULT '',
			step_key TEXT NOT NULL DEFAULT '',
			next_run_at TIMESTAMPTZ NOT NULL,
			once BOOLEAN NOT NULL DEFAULT false,
			persist BOOLEAN NOT NULL DEFAULT false,
			action JSONB,
			PRIMARY KEY (app, job, org_id, workflow_run_id, step_key)
		)`,
		`CREATE TABLE IF NOT EXISTS kaizengo.job_run (
			id TEXT PRIMARY KEY,
			org_id TEXT NOT NULL,
			user_id TEXT NOT NULL DEFAULT '',
			app TEXT NOT NULL,
			job TEXT NOT NULL,
			status TEXT NOT NULL,
			error TEXT NOT NULL DEFAULT '',
			scheduled_for TIMESTAMPTZ,
			manual BOOLEAN NOT NULL DEFAULT false,
			workflow_run_id TEXT NOT NULL DEFAULT '',
			step_key TEXT NOT NULL DEFAULT '',
			started_at TIMESTAMPTZ,
			finished_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)`,
		`CREATE INDEX IF NOT EXISTS job_run_org ON kaizengo.job_run (org_id, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if _, err := s.pool.Exec(ctx, stmt); err != nil {
			return fmt.Errorf("job schema: %w", err)
		}
	}
	return nil
}

func (s *PGStore) UpsertSchedule(ctx context.Context, row Schedule) error {
	var action []byte
	if row.Action != nil {
		raw, err := json.Marshal(row.Action)
		if err != nil {
			return err
		}
		action = raw
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO kaizengo.job_schedule
			(app, job, org_id, workflow_run_id, step_key, next_run_at, once, persist, action)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT (app, job, org_id, workflow_run_id, step_key) DO UPDATE SET
			next_run_at = EXCLUDED.next_run_at,
			once = EXCLUDED.once,
			persist = EXCLUDED.persist,
			action = EXCLUDED.action`,
		row.App, row.Job, row.OrgID, row.WorkflowRunID, row.StepKey, row.NextRunAt.UTC(), row.Once, row.Persist, action)
	return err
}

func (s *PGStore) GetSchedule(ctx context.Context, app, name, orgID, workflowRunID, stepKey string) (Schedule, bool, error) {
	var row Schedule
	var action []byte
	err := s.pool.QueryRow(ctx, `
		SELECT app, job, org_id, workflow_run_id, step_key, next_run_at, once, persist, action
		FROM kaizengo.job_schedule
		WHERE app = $1 AND job = $2 AND org_id = $3 AND workflow_run_id = $4 AND step_key = $5`,
		app, name, orgID, workflowRunID, stepKey).Scan(
		&row.App, &row.Job, &row.OrgID, &row.WorkflowRunID, &row.StepKey, &row.NextRunAt, &row.Once, &row.Persist, &action)
	if err == pgx.ErrNoRows {
		return Schedule{}, false, nil
	}
	if err != nil {
		return Schedule{}, false, err
	}
	if len(action) > 0 {
		var act Action
		if err := json.Unmarshal(action, &act); err != nil {
			return Schedule{}, false, err
		}
		row.Action = &act
	}
	return row, true, nil
}

func (s *PGStore) ListStepSchedules(ctx context.Context) ([]Schedule, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT app, job, org_id, workflow_run_id, step_key, next_run_at, once, persist, action
		FROM kaizengo.job_schedule
		WHERE workflow_run_id <> ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Schedule
	for rows.Next() {
		var row Schedule
		var action []byte
		if err := rows.Scan(&row.App, &row.Job, &row.OrgID, &row.WorkflowRunID, &row.StepKey, &row.NextRunAt, &row.Once, &row.Persist, &action); err != nil {
			return nil, err
		}
		if len(action) > 0 {
			var act Action
			if err := json.Unmarshal(action, &act); err != nil {
				return nil, err
			}
			row.Action = &act
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *PGStore) DeleteSchedule(ctx context.Context, app, name, orgID, workflowRunID, stepKey string) error {
	_, err := s.pool.Exec(ctx, `
		DELETE FROM kaizengo.job_schedule
		WHERE app = $1 AND job = $2 AND org_id = $3 AND workflow_run_id = $4 AND step_key = $5`,
		app, name, orgID, workflowRunID, stepKey)
	return err
}

func (s *PGStore) DeleteStep(ctx context.Context, workflowRunID, stepKey string) error {
	_, err := s.pool.Exec(ctx, `
		DELETE FROM kaizengo.job_schedule WHERE workflow_run_id = $1 AND step_key = $2`,
		workflowRunID, stepKey)
	return err
}

func (s *PGStore) DeleteWorkflowRun(ctx context.Context, workflowRunID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM kaizengo.job_schedule WHERE workflow_run_id = $1`, workflowRunID)
	return err
}

func (s *PGStore) DismissWorkflowRuns(ctx context.Context, workflowRunID, errText string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE kaizengo.job_run
		SET status = $1, error = $2, finished_at = NOW()
		WHERE workflow_run_id = $3 AND status = $4`,
		RunDismissed, errText, workflowRunID, RunRunning)
	return err
}

func (s *PGStore) CreateRun(ctx context.Context, run Run) error {
	if run.ID == "" {
		run.ID = uuid.NewString()
	}
	if run.CreatedAt.IsZero() {
		run.CreatedAt = time.Now()
	}
	var scheduled any
	if !run.ScheduledFor.IsZero() {
		scheduled = run.ScheduledFor.UTC()
	}
	var started any
	if !run.StartedAt.IsZero() {
		started = run.StartedAt.UTC()
	}
	var finished any
	if !run.FinishedAt.IsZero() {
		finished = run.FinishedAt.UTC()
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO kaizengo.job_run
			(id, org_id, user_id, app, job, status, error, scheduled_for, manual, workflow_run_id, step_key, started_at, finished_at, created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
		run.ID, run.OrgID, run.UserID, run.App, run.Job, run.Status, run.Error, scheduled, run.Manual,
		run.WorkflowRunID, run.StepKey, started, finished, run.CreatedAt.UTC())
	return err
}

func (s *PGStore) FinishRun(ctx context.Context, id, status, errText string) error {
	tag, err := s.pool.Exec(ctx, `
		UPDATE kaizengo.job_run SET status = $2, error = $3, finished_at = now() WHERE id = $1`,
		id, status, errText)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("job run %s not found", id)
	}
	return nil
}

func (s *PGStore) GetRun(ctx context.Context, id string) (Run, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, org_id, user_id, app, job, status, error, scheduled_for, manual,
			workflow_run_id, step_key, started_at, finished_at, created_at
		FROM kaizengo.job_run WHERE id = $1`, id)
	if err != nil {
		return Run{}, err
	}
	defer rows.Close()
	if !rows.Next() {
		return Run{}, fmt.Errorf("job run %s not found", id)
	}
	run, err := scanRun(rows)
	if err != nil {
		return Run{}, err
	}
	return run, rows.Err()
}

func (s *PGStore) ListRuns(ctx context.Context, orgID string) ([]Run, error) {
	q := `
		SELECT id, org_id, user_id, app, job, status, error, scheduled_for, manual,
			workflow_run_id, step_key, started_at, finished_at, created_at
		FROM kaizengo.job_run`
	var args []any
	if orgID != "" {
		q += ` WHERE org_id = $1`
		args = append(args, orgID)
	}
	q += ` ORDER BY created_at DESC`
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Run
	for rows.Next() {
		run, err := scanRun(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, run)
	}
	return out, rows.Err()
}

type scannable interface {
	Scan(dest ...any) error
}

func scanRun(row scannable) (Run, error) {
	var run Run
	var scheduled, started, finished *time.Time
	err := row.Scan(
		&run.ID, &run.OrgID, &run.UserID, &run.App, &run.Job, &run.Status, &run.Error,
		&scheduled, &run.Manual, &run.WorkflowRunID, &run.StepKey, &started, &finished, &run.CreatedAt)
	if err != nil {
		return Run{}, err
	}
	if scheduled != nil {
		run.ScheduledFor = *scheduled
	}
	if started != nil {
		run.StartedAt = *started
	}
	if finished != nil {
		run.FinishedAt = *finished
	}
	return run, nil
}
