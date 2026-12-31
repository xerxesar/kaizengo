package demo

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/postgres"
	"kaizengo/internal/runtime/engine"

	"github.com/google/uuid"
)

type env struct {
	ctx      context.Context
	host     *module.Host
	orgID    string
	userID   string
	orgTag   string
	factor   int
	created  int
	existing int
	notes    string
}

func (e *env) note(text string) {
	text = strings.TrimSpace(text)
	if text == "" {
		return
	}
	if e.notes == "" {
		e.notes = text
		return
	}
	e.notes += "; " + text
}

func (e *env) reg(app string) (*engine.ModelRegistry, error) {
	reg, err := engine.ModelsFromHost(e.host, app)
	if err != nil {
		return nil, fmt.Errorf("%s models unavailable: %w", app, err)
	}
	return reg, nil
}

func (e *env) id(app, model, key string) string {
	name := "kaizengo-demo:" + e.orgID + ":" + app + ":" + model + ":" + key
	return uuid.NewSHA1(uuid.NameSpaceURL, []byte(name)).String()
}

func (e *env) ensure(app, model, key string, fields map[string]any) (string, error) {
	reg, err := e.reg(app)
	if err != nil {
		return "", err
	}
	id := e.id(app, model, key)
	if _, err := reg.Get(e.ctx, e.orgID, model, id); err == nil {
		e.existing++
		return id, nil
	}
	clone := make(map[string]any, len(fields)+1)
	for k, v := range fields {
		clone[k] = v
	}
	clone["id"] = id
	if _, err := reg.Create(e.ctx, e.orgID, e.userID, model, clone); err != nil {
		return "", fmt.Errorf("%s.%s %s: %w", app, model, key, err)
	}
	e.created++
	return id, nil
}

// ensureMap is ensure with a function so callers can compute fields without
// allocating them when the deterministic record already exists.
func (e *env) ensureMap(app, model, key string, fields func() map[string]any) (string, error) {
	id := e.id(app, model, key)
	reg, err := e.reg(app)
	if err != nil {
		return "", err
	}
	if _, err := reg.Get(e.ctx, e.orgID, model, id); err == nil {
		e.existing++
		return id, nil
	}
	payload := fields()
	payload["id"] = id
	if _, err := reg.Create(e.ctx, e.orgID, e.userID, model, payload); err != nil {
		return "", fmt.Errorf("%s.%s %s: %w", app, model, key, err)
	}
	e.created++
	return id, nil
}

func (e *env) count(base int) int {
	if base <= 0 {
		return 0
	}
	n := base * e.factor
	if n < 1 {
		n = 1
	}
	return n
}

func (e *env) db() (*postgres.DB, error) {
	return postgres.FromHost(e.host)
}

func (e *env) pick(values []string, i int) string {
	if len(values) == 0 {
		return ""
	}
	if i < 0 {
		i = -i
	}
	return values[i%len(values)]
}

func (e *env) seq(i int) string {
	return fmt.Sprintf("%02d", i+1)
}

func (e *env) date(i int) string {
	return time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, i%720).Format("2006-01-02")
}

func (e *env) datetime(i int) string {
	base := time.Date(2025, 1, 1, 8, 0, 0, 0, time.UTC)
	t := base.Add(time.Duration(i%720)*24*time.Hour + time.Duration((i*7)%12)*time.Hour)
	return t.Format(time.RFC3339)
}

func (e *env) nowOffset(i int) time.Time {
	return time.Date(2025, 1, 1, 8, 0, 0, 0, time.UTC).Add(time.Duration(i) * 3 * time.Hour)
}

func (e *env) json(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}

func orgTag(orgID string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(orgID) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			if b.Len() == 4 {
				break
			}
		}
	}
	if b.Len() == 0 {
		return "demo"
	}
	return b.String()
}

func findID(records []engine.Record, field, value string) string {
	for _, rec := range records {
		if strings.EqualFold(fmt.Sprint(rec[field]), value) {
			return fmt.Sprint(rec["id"])
		}
	}
	return ""
}

func (e *env) findModelID(app, model, field, value string) string {
	reg, err := e.reg(app)
	if err != nil {
		return ""
	}
	rows, err := reg.ListAll(e.ctx, model)
	if err != nil {
		return ""
	}
	return findID(rows, field, value)
}

func (e *env) update(app, model, id string, fields map[string]any) error {
	reg, err := e.reg(app)
	if err != nil {
		return err
	}
	_, err = reg.Update(e.ctx, e.orgID, model, id, fields)
	return err
}
