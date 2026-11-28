package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"kaizengo/packages/sdk-go/appspec"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PGStore keeps runs, steps, and notifications in the platform schema.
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
		`CREATE TABLE IF NOT EXISTS kaizengo.workflow_run (
			id TEXT PRIMARY KEY,
			org_id TEXT NOT NULL,
			user_id TEXT NOT NULL DEFAULT '',
			app TEXT NOT NULL,
			workflow TEXT NOT NULL,
			status TEXT NOT NULL,
			error TEXT NOT NULL DEFAULT '',
			input JSONB NOT NULL DEFAULT '{}',
			definition JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)`,
		`CREATE TABLE IF NOT EXISTS kaizengo.workflow_step (
			id TEXT PRIMARY KEY,
			run_id TEXT NOT NULL REFERENCES kaizengo.workflow_run(id),
			step_key TEXT NOT NULL,
			position INT NOT NULL,
			type TEXT NOT NULL,
			status TEXT NOT NULL,
			error TEXT NOT NULL DEFAULT '',
			spec JSONB NOT NULL,
			output JSONB NOT NULL DEFAULT '{}',
			worker TEXT NOT NULL DEFAULT '',
			lease_until TIMESTAMPTZ
		)`,
		`CREATE INDEX IF NOT EXISTS workflow_step_claim ON kaizengo.workflow_step (status, position)`,
		`CREATE TABLE IF NOT EXISTS kaizengo.workflow_notification (
			id TEXT PRIMARY KEY,
			org_id TEXT NOT NULL,
			user_id TEXT NOT NULL DEFAULT '',
			run_id TEXT NOT NULL,
			step_key TEXT NOT NULL DEFAULT '',
			kind TEXT NOT NULL,
			audience TEXT NOT NULL DEFAULT '',
			message TEXT NOT NULL DEFAULT '',
			read BOOLEAN NOT NULL DEFAULT false,
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)`,
		`ALTER TABLE kaizengo.workflow_notification ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE kaizengo.workflow_notification ADD COLUMN IF NOT EXISTS read BOOLEAN NOT NULL DEFAULT false`,
		`CREATE INDEX IF NOT EXISTS workflow_note_user ON kaizengo.workflow_notification (org_id, user_id, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS kaizengo.workflow_mail (
			id TEXT PRIMARY KEY,
			org_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			run_id TEXT NOT NULL DEFAULT '',
			subject TEXT NOT NULL DEFAULT '',
			body TEXT NOT NULL DEFAULT '',
			read BOOLEAN NOT NULL DEFAULT false,
			created_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)`,
		`CREATE INDEX IF NOT EXISTS workflow_mail_user ON kaizengo.workflow_mail (org_id, user_id, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if _, err := s.pool.Exec(ctx, stmt); err != nil {
			return fmt.Errorf("workflow schema: %w", err)
		}
	}
	return nil
}

func (s *PGStore) CreateRun(ctx context.Context, run Run, steps []Step) error {
	if run.ID == "" {
		run.ID = uuid.NewString()
	}
	input, err := json.Marshal(run.Input)
	if err != nil {
		return err
	}
	def, err := json.Marshal(run.Definition)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	_, err = tx.Exec(ctx, `
		INSERT INTO kaizengo.workflow_run
			(id, org_id, user_id, app, workflow, status, error, input, definition)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		run.ID, run.OrgID, run.UserID, run.App, run.Workflow, run.Status, run.Error, input, def)
	if err != nil {
		return err
	}
	for i := range steps {
		st := steps[i]
		if st.ID == "" {
			st.ID = uuid.NewString()
		}
		spec, err := json.Marshal(st.Spec)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO kaizengo.workflow_step
				(id, run_id, step_key, position, type, status, spec)
			VALUES ($1,$2,$3,$4,$5,$6,$7)`,
			st.ID, run.ID, st.Key, st.Position, st.Type, st.Status, spec)
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *PGStore) Claim(ctx context.Context, worker string) (*Step, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
		SELECT s.id, s.run_id, s.step_key, s.position, s.type, s.status, s.error, s.spec, s.output,
		       r.definition
		FROM kaizengo.workflow_step s
		JOIN kaizengo.workflow_run r ON r.id = s.run_id
		WHERE s.status = $1 AND r.status = $2
		ORDER BY s.position, s.id
		FOR UPDATE OF s SKIP LOCKED`, StepPending, RunRunning)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type candidate struct {
		step Step
		def  []byte
	}
	var pending []candidate
	runSteps := map[string][]*Step{}
	for rows.Next() {
		var st Step
		var spec, output []byte
		var def []byte
		if err := rows.Scan(&st.ID, &st.RunID, &st.Key, &st.Position, &st.Type, &st.Status, &st.Error, &spec, &output, &def); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(spec, &st.Spec); err != nil {
			return nil, err
		}
		if len(output) > 0 {
			_ = json.Unmarshal(output, &st.Output)
		}
		pending = append(pending, candidate{step: st, def: def})
		runSteps[st.RunID] = append(runSteps[st.RunID], &st)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Load full step maps per run for readiness.
	for runID := range runSteps {
		all, err := s.stepsOfTx(ctx, tx, runID)
		if err != nil {
			return nil, err
		}
		runSteps[runID] = all
	}
	var pick *Step
	for _, c := range pending {
		var def appspec.WorkflowSpec
		if err := json.Unmarshal(c.def, &def); err != nil {
			continue
		}
		byKey := map[string]*Step{}
		for _, st := range runSteps[c.step.RunID] {
			byKey[st.Key] = st
		}
		flow := appspec.ResolvedFlow(def)
		if stepReady(c.step.Key, c.step.Spec, flow, byKey) {
			cp := c.step
			pick = &cp
			break
		}
	}
	if pick == nil {
		return nil, nil
	}
	row := tx.QueryRow(ctx, `
		UPDATE kaizengo.workflow_step
		SET status = $1, worker = $2, lease_until = now() + interval '30 seconds'
		WHERE id = $3
		RETURNING id, run_id, step_key, position, type, status, error, spec, output`,
		StepLeased, worker, pick.ID)
	st, err := scanStep(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return st, nil
}

func (s *PGStore) stepsOfTx(ctx context.Context, tx pgx.Tx, runID string) ([]*Step, error) {
	rows, err := tx.Query(ctx, `
		SELECT id, run_id, step_key, position, type, status, error, spec, output
		FROM kaizengo.workflow_step WHERE run_id = $1 ORDER BY position`, runID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*Step
	for rows.Next() {
		st, err := scanStep(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, st)
	}
	return out, rows.Err()
}

func (s *PGStore) GetRun(ctx context.Context, id string) (Run, []Step, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT id, org_id, user_id, app, workflow, status, error, input, definition, created_at
		FROM kaizengo.workflow_run WHERE id = $1`, id)
	run, err := scanRun(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Run{}, nil, fmt.Errorf("workflow run %s not found", id)
	}
	if err != nil {
		return Run{}, nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, run_id, step_key, position, type, status, error, spec, output
		FROM kaizengo.workflow_step WHERE run_id = $1 ORDER BY position`, id)
	if err != nil {
		return Run{}, nil, err
	}
	defer rows.Close()
	var steps []Step
	for rows.Next() {
		st, err := scanStep(rows)
		if err != nil {
			return Run{}, nil, err
		}
		steps = append(steps, *st)
	}
	return run, steps, rows.Err()
}

func (s *PGStore) ListRuns(ctx context.Context, orgID string) ([]Run, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, org_id, user_id, app, workflow, status, error, input, definition, created_at
		FROM kaizengo.workflow_run
		WHERE ($1 = '' OR org_id = $1)
		ORDER BY created_at DESC
		LIMIT 50`, orgID)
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

func (s *PGStore) ListNotifications(ctx context.Context, orgID string) ([]Notification, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, org_id, user_id, run_id, step_key, kind, audience, message, read, created_at
		FROM kaizengo.workflow_notification
		WHERE ($1 = '' OR org_id = $1)
		ORDER BY created_at DESC
		LIMIT 100`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Notification
	for rows.Next() {
		var n Notification
		if err := rows.Scan(&n.ID, &n.OrgID, &n.UserID, &n.RunID, &n.StepKey, &n.Kind, &n.Audience, &n.Message, &n.Read, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (s *PGStore) ListForUser(ctx context.Context, orgID, userID string) ([]Notification, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, org_id, user_id, run_id, step_key, kind, audience, message, read, created_at
		FROM kaizengo.workflow_notification
		WHERE org_id = $1 AND user_id = $2
		ORDER BY created_at DESC
		LIMIT 50`, orgID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Notification
	for rows.Next() {
		var n Notification
		if err := rows.Scan(&n.ID, &n.OrgID, &n.UserID, &n.RunID, &n.StepKey, &n.Kind, &n.Audience, &n.Message, &n.Read, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (s *PGStore) ListMail(ctx context.Context, orgID, userID string) ([]Mail, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, org_id, user_id, run_id, subject, body, read, created_at
		FROM kaizengo.workflow_mail
		WHERE org_id = $1 AND user_id = $2
		ORDER BY created_at DESC
		LIMIT 50`, orgID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Mail
	for rows.Next() {
		var m Mail
		if err := rows.Scan(&m.ID, &m.OrgID, &m.UserID, &m.RunID, &m.Subject, &m.Body, &m.Read, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *PGStore) SaveMail(ctx context.Context, m Mail) error {
	if m.ID == "" {
		m.ID = uuid.NewString()
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO kaizengo.workflow_mail
			(id, org_id, user_id, run_id, subject, body, read)
		VALUES ($1,$2,$3,$4,$5,$6,$7)`,
		m.ID, m.OrgID, m.UserID, m.RunID, m.Subject, m.Body, m.Read)
	return err
}

func (s *PGStore) MarkRead(ctx context.Context, orgID, userID, kind, id string) error {
	table := "kaizengo.workflow_notification"
	if kind == "mail" {
		table = "kaizengo.workflow_mail"
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE `+table+` SET read = true
		WHERE id = $1 AND org_id = $2 AND user_id = $3`, id, orgID, userID)
	return err
}

func (s *PGStore) MarkAllRead(ctx context.Context, orgID, userID, kind string) error {
	table := "kaizengo.workflow_notification"
	if kind == "mail" {
		table = "kaizengo.workflow_mail"
	}
	_, err := s.pool.Exec(ctx, `
		UPDATE `+table+` SET read = true
		WHERE org_id = $1 AND user_id = $2 AND read = false`, orgID, userID)
	return err
}

func (s *PGStore) FinishStep(ctx context.Context, runID, stepID, stepStatus, runStatus, errText string, output map[string]any) error {
	raw, err := json.Marshal(output)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `
		UPDATE kaizengo.workflow_step
		SET status = $1, error = $2, output = $3, lease_until = NULL
		WHERE id = $4 AND run_id = $5`, stepStatus, errText, raw, stepID, runID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("workflow step %s not found", stepID)
	}
	runErr := ""
	if runStatus == RunFailed {
		runErr = errText
	}
	if _, err := tx.Exec(ctx, `UPDATE kaizengo.workflow_run SET status = $1, error = $2 WHERE id = $3`, runStatus, runErr, runID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PGStore) Notify(ctx context.Context, n Notification) error {
	if n.ID == "" {
		n.ID = uuid.NewString()
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO kaizengo.workflow_notification
			(id, org_id, user_id, run_id, step_key, kind, audience, message, read)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		n.ID, n.OrgID, n.UserID, n.RunID, n.StepKey, n.Kind, n.Audience, n.Message, n.Read)
	return err
}

type scanner interface {
	Scan(dest ...any) error
}

func scanRun(row scanner) (Run, error) {
	var run Run
	var input, def []byte
	var created time.Time
	err := row.Scan(&run.ID, &run.OrgID, &run.UserID, &run.App, &run.Workflow, &run.Status, &run.Error, &input, &def, &created)
	if err != nil {
		return Run{}, err
	}
	run.CreatedAt = created
	_ = json.Unmarshal(input, &run.Input)
	_ = json.Unmarshal(def, &run.Definition)
	return run, nil
}

func scanStep(row scanner) (*Step, error) {
	var st Step
	var spec, output []byte
	err := row.Scan(&st.ID, &st.RunID, &st.Key, &st.Position, &st.Type, &st.Status, &st.Error, &spec, &output)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(spec, &st.Spec)
	_ = json.Unmarshal(output, &st.Output)
	return &st, nil
}
