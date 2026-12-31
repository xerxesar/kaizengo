package workforce

import (
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("workforce", "refreshCertificationStatuses", handleRefreshCertificationStatuses)
	engine.RegisterCommandHandler("workforce", "createEmployeeOnboarding", handleCreateEmployeeOnboarding)
	engine.RegisterCommandHandler("workforce", "completeOnboarding", handleCompleteOnboarding)
	engine.RegisterCommandHandler("workforce", "cancelOnboarding", handleCancelOnboarding)
	engine.RegisterCommandHandler("workforce", "completeOnboardingTask", handleCompleteOnboardingTask)
	module.Register(engine.New(engine.Options{
		AppName:    "workforce",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}

func handleRefreshCertificationStatuses(c engine.HandlerCtx, _ map[string]any) (any, error) {
	ictx := engine.WithInternal(c.Context)
	today := time.Now().UTC().Format("2006-01-02")
	updated := 0

	certs, err := c.Models.List(ictx, c.OrgID, "certification")
	if err != nil {
		return nil, err
	}
	for _, cert := range certs {
		expiry := dateOnly(cert["expiryDate"])
		if expiry == "" {
			continue
		}
		target := "valid"
		if expiry < today {
			target = "expired"
		}
		if str(cert["status"]) == target {
			continue
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "certification", str(cert["id"]), map[string]any{"status": target}); err != nil {
			return nil, err
		}
		updated++
	}

	docs, err := c.Models.List(ictx, c.OrgID, "employee_document")
	if err != nil {
		return nil, err
	}
	for _, doc := range docs {
		expiry := dateOnly(doc["expiryDate"])
		if expiry == "" || str(doc["status"]) == "missing" {
			continue
		}
		target := "valid"
		if expiry < today {
			target = "expired"
		}
		if str(doc["status"]) == target {
			continue
		}
		if _, err := c.Models.Update(ictx, c.OrgID, "employee_document", str(doc["id"]), map[string]any{"status": target}); err != nil {
			return nil, err
		}
		updated++
	}
	return fmt.Sprintf("updated %d certification/document statuses", updated), nil
}

func handleCreateEmployeeOnboarding(c engine.HandlerCtx, args map[string]any) (any, error) {
	employeeID := str(args["employeeId"])
	if employeeID == "" {
		return nil, fmt.Errorf("employeeId is required")
	}
	ictx := engine.WithInternal(c.Context)
	if _, err := c.Models.Get(ictx, c.OrgID, "employee", employeeID); err != nil {
		return nil, fmt.Errorf("employee not found: %w", err)
	}
	templateID := str(args["templateId"])
	var tpl engine.Record
	if templateID != "" {
		var err error
		tpl, err = c.Models.Get(ictx, c.OrgID, "onboarding_template", templateID)
		if err != nil {
			return nil, fmt.Errorf("onboarding template not found: %w", err)
		}
	} else {
		templates, err := c.Models.List(ictx, c.OrgID, "onboarding_template")
		if err != nil {
			return nil, err
		}
		for _, t := range templates {
			if truthy(t["active"]) {
				tpl = t
				templateID = str(t["id"])
				break
			}
		}
	}
	startDate := dateOnly(args["startDate"])
	if startDate == "" {
		startDate = time.Now().UTC().Format("2006-01-02")
	}
	fields := map[string]any{
		"employeeId": employeeID,
		"startDate":  startDate,
		"targetDate": str(args["targetDate"]),
		"notes":      str(args["notes"]),
	}
	if templateID != "" {
		fields["templateId"] = templateID
	}
	ob, err := c.Models.Create(ictx, c.OrgID, c.UserID, "employee_onboarding", fields)
	if err != nil {
		return nil, err
	}
	if tpl != nil {
		tasks, err := c.Models.List(ictx, c.OrgID, "onboarding_template_task")
		if err != nil {
			return nil, err
		}
		for _, tt := range tasks {
			if str(tt["templateId"]) != templateID {
				continue
			}
			dueDate := ""
			if days := int(num(tt["dueDays"])); days >= 0 {
				if t, err := time.Parse("2006-01-02", startDate); err == nil {
					dueDate = t.AddDate(0, 0, days).Format("2006-01-02")
				}
			}
			if _, err := c.Models.Create(ictx, c.OrgID, c.UserID, "onboarding_task", map[string]any{
				"onboardingId": str(ob["id"]),
				"title":        str(tt["title"]),
				"category":     str(tt["category"]),
				"required":     truthy(tt["required"]),
				"dueDate":      dueDate,
				"status":       "pending",
			}); err != nil {
				return nil, err
			}
		}
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "employee_onboarding", str(ob["id"]), "status", "in_progress"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "employee_onboarding", str(ob["id"]))
}

func handleCompleteOnboarding(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	ob, err := c.Models.Get(ictx, c.OrgID, "employee_onboarding", id)
	if err != nil {
		return nil, err
	}
	if str(ob["status"]) != "in_progress" {
		return nil, fmt.Errorf("only in-progress onboarding can be completed (status is %s)", str(ob["status"]))
	}
	tasks, err := c.Models.List(ictx, c.OrgID, "onboarding_task")
	if err != nil {
		return nil, err
	}
	var pending []string
	for _, t := range tasks {
		if str(t["onboardingId"]) != id {
			continue
		}
		if truthy(t["required"]) && str(t["status"]) == "pending" {
			pending = append(pending, str(t["title"]))
		}
	}
	if len(pending) > 0 {
		return nil, fmt.Errorf("required onboarding tasks still pending: %s", strings.Join(pending, ", "))
	}
	if _, err := c.Models.Update(ictx, c.OrgID, "employee_onboarding", id, map[string]any{
		"completedAt": time.Now().UTC().Format(time.RFC3339),
	}); err != nil {
		return nil, err
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "employee_onboarding", id, "status", "completed"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "employee_onboarding", id)
}

func handleCancelOnboarding(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	if _, err := c.Models.Get(ictx, c.OrgID, "employee_onboarding", id); err != nil {
		return nil, err
	}
	if err := c.Models.SetLifecycleStatus(c.Context, c.OrgID, "employee_onboarding", id, "status", "cancelled"); err != nil {
		return nil, err
	}
	return c.Models.Get(ictx, c.OrgID, "employee_onboarding", id)
}

func handleCompleteOnboardingTask(c engine.HandlerCtx, args map[string]any) (any, error) {
	id := str(args["id"])
	if id == "" {
		return nil, fmt.Errorf("id is required")
	}
	ictx := engine.WithInternal(c.Context)
	task, err := c.Models.Get(ictx, c.OrgID, "onboarding_task", id)
	if err != nil {
		return nil, err
	}
	if str(task["status"]) == "completed" {
		return task, nil
	}
	return c.Models.Update(ictx, c.OrgID, "onboarding_task", id, map[string]any{
		"status":      "completed",
		"completedAt": time.Now().UTC().Format(time.RFC3339),
	})
}

func str(v any) string {
	if v == nil {
		return ""
	}
	s := strings.TrimSpace(fmt.Sprint(v))
	if s == "<nil>" {
		return ""
	}
	return s
}

func num(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	default:
		var f float64
		fmt.Sscan(str(v), &f)
		return f
	}
}

func truthy(v any) bool {
	switch b := v.(type) {
	case bool:
		return b
	default:
		return strings.EqualFold(str(v), "true")
	}
}

func dateOnly(v any) string {
	if t, ok := v.(time.Time); ok && !t.IsZero() {
		return t.Format("2006-01-02")
	}
	s := str(v)
	if len(s) >= 10 {
		return s[:10]
	}
	return s
}
