// Package demo seeds deterministic, idempotent demo/benchmark data across all
// loaded KaizenGo apps. Seeded rows use deterministic IDs derived from the
// organization and a stable key so reruns skip existing rows and cross-app
// references stay valid.
package demo

import (
	"context"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const DefaultScale = "medium"

type Options struct {
	OrgID  string
	UserID string
	Scale  string
	Apps   []string
}

type AppReport struct {
	App      string `json:"app"`
	Status   string `json:"status"` // seeded | skipped | error
	Created  int    `json:"created"`
	Existing int    `json:"existing"`
	Note     string `json:"note,omitempty"`
	Error    string `json:"error,omitempty"`
}

type Report struct {
	OrgID         string      `json:"orgId"`
	Scale         string      `json:"scale"`
	Factor        int         `json:"factor"`
	Apps          []AppReport `json:"apps"`
	TotalCreated  int         `json:"totalCreated"`
	TotalExisting int         `json:"totalExisting"`
	DurationMS    int64       `json:"durationMs"`
}

func (r Report) HasErrors() bool {
	for _, app := range r.Apps {
		if app.Status == "error" {
			return true
		}
	}
	return false
}

func (r Report) ErrorSummary() string {
	parts := make([]string, 0)
	for _, app := range r.Apps {
		if app.Status == "error" {
			parts = append(parts, app.App+": "+app.Error)
		}
	}
	return strings.Join(parts, "; ")
}

// ParseScale maps small/medium/large or a positive integer multiplier.
func ParseScale(raw string) (label string, factor int, err error) {
	value := strings.ToLower(strings.TrimSpace(raw))
	if value == "" {
		return DefaultScale, 2, nil
	}
	switch value {
	case "small", "s":
		return "small", 1, nil
	case "medium", "m":
		return "medium", 2, nil
	case "large", "l":
		return "large", 5, nil
	}
	n, convErr := strconv.Atoi(value)
	if convErr != nil || n < 1 || n > 50 {
		return "", 0, fmt.Errorf("unknown scale %q (use small, medium, large, or 1-50)", raw)
	}
	if n == 1 {
		return "small", n, nil
	}
	if n == 2 {
		return "medium", n, nil
	}
	if n == 5 {
		return "large", n, nil
	}
	return fmt.Sprintf("x%d", n), n, nil
}

type seeder func(e *env) error

// seederOrder is dependency-friendly; unknown apps are appended alphabetically.
var seederOrder = []string{
	"identity", "permissions", "auth", "preferences",
	"home", "ai", "hellospec", "inventory", "billing", "maps", "storage",
	"forms", "website", "automation", "duties", "mines", "procure",
	"appman", "audit", "settings", "status", "typesense",
}

var seeders = map[string]seeder{
	"identity":    seedIdentity,
	"permissions": seedPermissions,
	"auth":        seedAuth,
	"preferences": seedPreferences,
	"home":        seedHome,
	"ai":          seedAI,
	"hellospec":   seedHelloSpec,
	"inventory":   seedInventory,
	"billing":     seedBilling,
	"maps":        seedMaps,
	"storage":     seedStorage,
	"forms":       seedForms,
	"website":     seedWebsite,
	"automation":  seedAutomation,
	"duties":      seedDuties,
	"mines":       seedMines,
	"procure":     seedProcure,
	"appman":      seedAppman,
	"audit":       seedAudit,
	"settings":    seedSettings,
	"status":      seedStatus,
	"typesense":   seedTypesense,
}

// Apps returns the apps with a registered demo seeder.
func Apps() []string {
	out := make([]string, len(seederOrder))
	copy(out, seederOrder)
	return out
}

// AdminIdentity finds the admin user's org and id in a freshly seeded database.
// The admin email follows KaizenGo_ADMIN_EMAIL (default admin@kaizengo.local).
func AdminIdentity(ctx context.Context, host *module.Host, email string) (orgID, userID string, err error) {
	if host == nil {
		return "", "", fmt.Errorf("demo: host is required")
	}
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		email = strings.ToLower(strings.TrimSpace(os.Getenv("KaizenGo_ADMIN_EMAIL")))
	}
	if email == "" {
		email = "admin@kaizengo.local"
	}
	reg, err := engine.ModelsFromHost(host, "identity")
	if err != nil {
		return "", "", fmt.Errorf("demo: identity models unavailable: %w", err)
	}
	rows, err := reg.ListAll(engine.WithInternal(ctx), "user")
	if err != nil {
		return "", "", fmt.Errorf("demo: list users: %w", err)
	}
	for _, rec := range rows {
		if strings.EqualFold(strings.TrimSpace(fmt.Sprint(rec["email"])), email) {
			orgID = strings.TrimSpace(fmt.Sprint(rec["orgId"]))
			userID = strings.TrimSpace(fmt.Sprint(rec["id"]))
			if orgID != "" && userID != "" {
				return orgID, userID, nil
			}
		}
	}
	return "", "", fmt.Errorf("demo: admin user %q not found", email)
}

// Run seeds the requested (or all loaded) apps for one organization.
func Run(ctx context.Context, host *module.Host, opts Options) (Report, error) {
	if host == nil {
		return Report{}, fmt.Errorf("demo: host is required")
	}
	orgID := strings.TrimSpace(opts.OrgID)
	if orgID == "" {
		return Report{}, fmt.Errorf("demo: organization is required")
	}
	userID := strings.TrimSpace(opts.UserID)
	if userID == "" {
		return Report{}, fmt.Errorf("demo: user is required")
	}
	scaleLabel, factor, err := ParseScale(opts.Scale)
	if err != nil {
		return Report{}, err
	}

	loaded := map[string]bool{}
	for _, mf := range host.Loaded {
		loaded[mf.Name] = true
	}
	names := targetApps(opts.Apps, loaded)
	start := time.Now()
	report := Report{OrgID: orgID, Scale: scaleLabel, Factor: factor}

	for _, appName := range names {
		appReport := AppReport{App: appName}
		if !loaded[appName] {
			appReport.Status = "skipped"
			appReport.Note = "app is not loaded"
			report.Apps = append(report.Apps, appReport)
			continue
		}
		fn := seeders[appName]
		if fn == nil {
			appReport.Status = "skipped"
			appReport.Note = "no demo seeder registered"
			report.Apps = append(report.Apps, appReport)
			continue
		}
		e := &env{
			ctx:    engine.WithInternal(ctx),
			host:   host,
			orgID:  orgID,
			userID: userID,
			factor: factor,
			orgTag: orgTag(orgID),
		}
		if runErr := fn(e); runErr != nil {
			appReport.Status = "error"
			appReport.Error = runErr.Error()
		} else if e.notes != "" {
			appReport.Status = "seeded"
			appReport.Note = e.notes
		} else if e.created == 0 && e.existing > 0 {
			appReport.Status = "seeded"
			appReport.Note = "already seeded"
		} else if e.created == 0 {
			appReport.Status = "skipped"
			appReport.Note = "nothing to seed"
		} else {
			appReport.Status = "seeded"
		}
		appReport.Created = e.created
		appReport.Existing = e.existing
		report.Apps = append(report.Apps, appReport)
		report.TotalCreated += e.created
		report.TotalExisting += e.existing
	}
	report.DurationMS = time.Since(start).Milliseconds()
	return report, nil
}

func targetApps(requested []string, loaded map[string]bool) []string {
	if len(requested) > 0 {
		seen := map[string]bool{}
		out := make([]string, 0, len(requested))
		for _, raw := range requested {
			name := strings.ToLower(strings.TrimSpace(raw))
			if name == "" || seen[name] {
				continue
			}
			seen[name] = true
			out = append(out, name)
		}
		// Keep known order where possible, then any extras.
		ordered := make([]string, 0, len(out))
		for _, name := range seederOrder {
			if seen[name] {
				ordered = append(ordered, name)
				delete(seen, name)
			}
		}
		extras := make([]string, 0, len(seen))
		for name := range seen {
			extras = append(extras, name)
		}
		sort.Strings(extras)
		return append(ordered, extras...)
	}
	out := make([]string, 0, len(seederOrder))
	seen := map[string]bool{}
	for _, name := range seederOrder {
		if seen[name] {
			continue
		}
		seen[name] = true
		out = append(out, name)
	}
	// Include any other loaded app so future apps are reported.
	extra := make([]string, 0)
	for name := range loaded {
		if !seen[name] {
			extra = append(extra, name)
		}
	}
	sort.Strings(extra)
	return append(out, extra...)
}
