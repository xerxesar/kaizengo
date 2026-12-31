package engine

import (
	"context"
	"fmt"
	"strings"
	gotime "time"

	"github.com/jackc/pgx/v5/pgxpool"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/platform/config"
	ptime "kaizengo/internal/platform/time"
)

// calendarColumn is the derived date column for a field in a calendar adapter
// (e.g. "due_at__cal_persian"). Canonical columns remain the source of truth.
func calendarColumn(f appspec.FieldSpec, calendarID string) string {
	return colName(f.Name) + "__cal_" + calendarID
}

func isCalendarField(f appspec.FieldSpec) bool {
	t := f.CanonicalType()
	return t == appspec.TypeDate || t == appspec.TypeDatetime
}

// calendarDerivedValue maps a canonical date/datetime value into the civil date
// of the given calendar in the platform timezone. Dates are calendar days and
// are not timezone-shifted; datetimes are instants converted to the timezone.
func calendarDerivedValue(f appspec.FieldSpec, value any, cal ptime.Calendar, timezone string) string {
	raw := strings.TrimSpace(fmt.Sprint(value))
	if raw == "" || raw == "<nil>" {
		return ""
	}
	if f.CanonicalType() == appspec.TypeDate {
		parts, ok := parseCivilDate(raw)
		if !ok {
			return ""
		}
		d := cal.FromGregorian(parts)
		return formatCivilDate(d)
	}
	t, ok := parseInstant(raw, timezone)
	if !ok {
		return ""
	}
	loc, err := ptime.Location(timezone)
	if err != nil {
		loc = gotime.UTC
	}
	local := t.In(loc)
	d := cal.FromGregorian(ptime.Date{Year: local.Year(), Month: int(local.Month()), Day: local.Day()})
	return formatCivilDate(d)
}

func formatCivilDate(d ptime.Date) string {
	return fmt.Sprintf("%04d-%02d-%02d", d.Year, d.Month, d.Day)
}

func parseCivilDate(raw string) (ptime.Date, bool) {
	raw = strings.TrimSpace(raw)
	if len(raw) >= 10 {
		raw = raw[:10]
	}
	t, err := gotime.Parse("2006-01-02", raw)
	if err != nil {
		return ptime.Date{}, false
	}
	return ptime.Date{Year: t.Year(), Month: int(t.Month()), Day: t.Day()}, true
}

func parseInstant(raw, timezone string) (gotime.Time, bool) {
	raw = strings.TrimSpace(raw)
	if t, err := gotime.Parse(gotime.RFC3339Nano, raw); err == nil {
		return t, true
	}
	loc, err := ptime.Location(timezone)
	if err != nil {
		loc = gotime.UTC
	}
	for _, layout := range []string{"2006-01-02T15:04:05", "2006-01-02T15:04", "2006-01-02 15:04:05", "2006-01-02"} {
		if t, err := gotime.ParseInLocation(layout, raw, loc); err == nil {
			return t, true
		}
	}
	return gotime.Time{}, false
}

// ensureCalendarColumns adds the derived columns for currently enabled
// calendars to one model table and backfills rows when a column is new.
func ensureCalendarColumns(ctx context.Context, pool *pgxpool.Pool, schema, table string, model appspec.ModelSpec) error {
	calendars := ptime.EnabledCalendars()
	if len(calendars) == 0 {
		return nil
	}
	timezone := config.DefaultTimezone()
	qt := quoteIdent(schema) + "." + quoteIdent(table)
	for _, f := range model.Fields {
		if !f.Column() || !isCalendarField(f) {
			continue
		}
		for _, cal := range calendars {
			col := calendarColumn(f, cal.ID())
			had, err := columnExists(ctx, pool, schema, table, col)
			if err != nil {
				return err
			}
			if _, err := pool.Exec(ctx, fmt.Sprintf(
				`ALTER TABLE %s ADD COLUMN IF NOT EXISTS %s TEXT NOT NULL DEFAULT ''`,
				qt, quoteIdent(col),
			)); err != nil {
				return err
			}
			if _, err := pool.Exec(ctx, fmt.Sprintf(
				`CREATE INDEX IF NOT EXISTS %s ON %s (%s, %s)`,
				quoteIdent(trimIdent("idx_"+table+"_"+col)), qt, quoteIdent("org_id"), quoteIdent(col),
			)); err != nil {
				return err
			}
			if had {
				continue
			}
			if err := backfillCalendarColumn(ctx, pool, schema, table, f, cal, timezone); err != nil {
				return err
			}
		}
	}
	return nil
}

func backfillCalendarColumn(ctx context.Context, pool *pgxpool.Pool, schema, table string, f appspec.FieldSpec, cal ptime.Calendar, timezone string) error {
	qt := quoteIdent(schema) + "." + quoteIdent(table)
	fieldCol := quoteIdent(colName(f.Name))
	derivedCol := quoteIdent(calendarColumn(f, cal.ID()))
	rows, err := pool.Query(ctx, fmt.Sprintf(
		`SELECT id, %s FROM %s WHERE %s <> '' AND %s = ''`, fieldCol, qt, fieldCol, derivedCol,
	))
	if err != nil {
		return err
	}
	type row struct{ id, value, derived string }
	var updates []row
	for rows.Next() {
		var id, value string
		if err := rows.Scan(&id, &value); err != nil {
			rows.Close()
			return err
		}
		derived := calendarDerivedValue(f, value, cal, timezone)
		if derived != "" {
			updates = append(updates, row{id: id, derived: derived})
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, u := range updates {
		if _, err := pool.Exec(ctx, fmt.Sprintf(
			`UPDATE %s SET %s = $2 WHERE id = $1`, qt, derivedCol,
		), u.id, u.derived); err != nil {
			return err
		}
	}
	return nil
}

// calendarDerivedAssignments returns column/value pairs for a write payload.
func calendarDerivedAssignments(model appspec.ModelSpec, p map[string]any) ([]string, []any) {
	calendars := ptime.EnabledCalendars()
	if len(calendars) == 0 {
		return nil, nil
	}
	timezone := config.DefaultTimezone()
	var cols []string
	var vals []any
	for _, f := range model.Fields {
		if !f.Column() || !isCalendarField(f) {
			continue
		}
		v, ok := p[f.Name]
		if !ok {
			continue
		}
		for _, cal := range calendars {
			cols = append(cols, calendarColumn(f, cal.ID()))
			vals = append(vals, calendarDerivedValue(f, v, cal, timezone))
		}
	}
	return cols, vals
}
