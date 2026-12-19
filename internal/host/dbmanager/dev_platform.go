package dbmanager

import (
	"net/http"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

// HandleDevPlatform reports whether the default database platform is built and
// lists dynamic-domain warnings. Dev-only (kaizengo dev); not for production probes.
func (rt *Runtime) HandleDevPlatform(w http.ResponseWriter, r *http.Request) {
	if !module.DevMode() {
		http.NotFound(w, r)
		return
	}
	name := rt.Store.Default()
	if name == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"ok":    false,
			"error": "no default database in catalog",
		})
		return
	}
	plat, err := rt.ensure(r.Context(), name)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{
			"ok":       false,
			"database": name,
			"error":    err.Error(),
		})
		return
	}
	warnings := engine.DomainWarnings(r.Context(), plat.Host)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"database": name,
		"warnings": warnings,
	})
}