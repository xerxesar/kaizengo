package shell

import (
	"fmt"
	"strings"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/demo"
)

const demoUsage = "demo seed [app …] [--scale small|medium|large|N]"

func cmdDemo(s *session, args []string) (string, any, error) {
	if len(args) == 0 || strings.ToLower(args[0]) != "seed" {
		return "", nil, fmt.Errorf("usage: %s", demoUsage)
	}
	scale := demo.DefaultScale
	apps := make([]string, 0)
	for i := 1; i < len(args); i++ {
		tok := args[i]
		switch {
		case tok == "--scale":
			if i+1 >= len(args) {
				return "", nil, fmt.Errorf("--scale needs small, medium, large, or a number")
			}
			i++
			scale = args[i]
		case strings.HasPrefix(tok, "--scale="):
			scale = strings.TrimPrefix(tok, "--scale=")
		case strings.HasPrefix(tok, "--"):
			return "", nil, fmt.Errorf("unknown flag %s (usage: %s)", tok, demoUsage)
		default:
			for _, part := range strings.Split(tok, ",") {
				if part = strings.ToLower(strings.TrimSpace(part)); part != "" {
					apps = append(apps, part)
				}
			}
		}
	}
	if _, _, err := demo.ParseScale(scale); err != nil {
		return "", nil, err
	}

	ex, ok := s.ex.(SchemaExecutor)
	if !ok || ex.Host == nil {
		return "", nil, fmt.Errorf("demo seed requires the live platform host")
	}
	principal, ok := auth.PrincipalFrom(s.ctx)
	if !ok || principal == nil {
		return "", nil, fmt.Errorf("demo seed requires an authenticated user")
	}
	if err := requireDemoAdmin(s); err != nil {
		return "", nil, err
	}
	if len(apps) > 0 {
		known := map[string]bool{}
		for _, name := range demo.Apps() {
			known[name] = true
		}
		for _, name := range apps {
			if !known[name] {
				return "", nil, fmt.Errorf("unknown app %q for demo seed (known: %s)", name, strings.Join(demo.Apps(), ", "))
			}
		}
	}
	report, err := demo.Run(s.ctx, ex.Host, demo.Options{
		OrgID: principal.OrgID, UserID: principal.UserID, Scale: scale, Apps: apps,
	})
	if err != nil {
		return "", nil, err
	}
	text := formatDemoReport(report)
	if report.HasErrors() {
		return text, report, fmt.Errorf("demo seed failed: %s", report.ErrorSummary())
	}
	return text, report, nil
}

func requireDemoAdmin(s *session) error {
	data, err := s.ex.Exec(s.ctx, `{ me { roles } }`, nil)
	if err != nil {
		return fmt.Errorf("demo seed could not verify admin role: %w", err)
	}
	me, _ := data["me"].(map[string]any)
	roles, _ := me["roles"].([]any)
	for _, raw := range roles {
		if strings.EqualFold(fmt.Sprint(raw), "admin") {
			return nil
		}
	}
	return fmt.Errorf("demo seed requires the admin role")
}

func formatDemoReport(report demo.Report) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Demo seed (%s x%d) — org %s\n", report.Scale, report.Factor, report.OrgID)
	rows := make([][]string, 0, len(report.Apps))
	for _, app := range report.Apps {
		note := app.Note
		if app.Error != "" {
			note = app.Error
		}
		rows = append(rows, []string{
			app.App, app.Status, fmt.Sprint(app.Created), fmt.Sprint(app.Existing), note,
		})
	}
	if len(rows) > 0 {
		b.WriteString(table([]string{"app", "status", "created", "existing", "note"}, rows))
		b.WriteString("\n")
	}
	fmt.Fprintf(&b, "Total: %d created, %d existing, %d ms\n",
		report.TotalCreated, report.TotalExisting, report.DurationMS)
	return strings.TrimRight(b.String(), "\n")
}
