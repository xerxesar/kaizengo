package preferences

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// StoredPreference is one user's saved preference row.
type StoredPreference struct {
	Locale      string
	MenuDisplay string
	Theme       string
}

// Store persists per-user preferences in the preferences schema.
type Store struct {
	pool   *pgxpool.Pool
	schema string
}

func NewStore(pool *pgxpool.Pool, schema string) *Store {
	if strings.TrimSpace(schema) == "" {
		schema = "preferences"
	}
	return &Store{pool: pool, schema: schema}
}

func (s *Store) Get(ctx context.Context, orgID, userID string) (*StoredPreference, error) {
	var pref StoredPreference
	err := s.pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT locale, menu_display, theme FROM %s WHERE org_id = $1 AND user_id = $2`,
		s.t("user_preferences"),
	), orgID, userID).Scan(&pref.Locale, &pref.MenuDisplay, &pref.Theme)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &pref, nil
}

func (s *Store) Upsert(ctx context.Context, orgID, userID string, pref StoredPreference) error {
	_, err := s.pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s (org_id, user_id, locale, menu_display, theme, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 ON CONFLICT (org_id, user_id) DO UPDATE SET
		   locale = EXCLUDED.locale,
		   menu_display = EXCLUDED.menu_display,
		   theme = EXCLUDED.theme,
		   updated_at = EXCLUDED.updated_at`,
		s.t("user_preferences"),
	), orgID, userID, pref.Locale, pref.MenuDisplay, pref.Theme, time.Now().UTC())
	return err
}

func (s *Store) Delete(ctx context.Context, orgID, userID string) error {
	_, err := s.pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s WHERE org_id = $1 AND user_id = $2`,
		s.t("user_preferences"),
	), orgID, userID)
	return err
}

func (s *Store) t(name string) string {
	return `"` + strings.ReplaceAll(s.schema, `"`, `""`) + `"."` + strings.ReplaceAll(name, `"`, `""`) + `"`
}
