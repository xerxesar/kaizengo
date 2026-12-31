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
	module.Register(engine.New(engine.Options{
		AppName:    "workforce",
		Version:    "0.1.0",
		AutoSchema: true,
	}))
}

func handleRefreshCertificationStatuses(c engine.HandlerCtx, _ map[string]any) (any, error) {
	ictx := engine.WithInternal(c.Context)
	certs, err := c.Models.List(ictx, c.OrgID, "certification")
	if err != nil {
		return nil, err
	}
	today := time.Now().UTC().Format("2006-01-02")
	expired, valid := 0, 0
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
		if target == "expired" {
			expired++
		} else {
			valid++
		}
	}
	return fmt.Sprintf("updated certifications: %d expired, %d valid", expired, valid), nil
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
