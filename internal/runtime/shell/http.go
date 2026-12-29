package shell

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	"kaizengo/internal/runtime/engine"

	"github.com/go-chi/chi/v5"
)

// DefaultLanding is the browser path for the shell home screen (/app/home/home).
const DefaultLanding = "/app/home/home"

// MountHTTP registers platform shell routes: GraphQL, nav/keymap catalogs, static
// assets, and the product SPA at /app/*.
func MountHTTP(host *module.Host) error {
	r := host.Router

	r.Get("/", http.RedirectHandler(DefaultLanding, http.StatusFound).ServeHTTP)
	r.Get("/health", module.Health)
	if module.DevAutoReload() {
		r.Get("/__kaizengo_dev/reload-sse", module.DevReloadSSE)
	}

	gql, err := host.GQL.Handler()
	if err != nil {
		return fmt.Errorf("graphql schema: %w", err)
	}

	r.Group(func(protected chi.Router) {
		protected.Use(auth.RequireAuth)
		protected.Handle("/graphql", gql)
		protected.Get("/api/apps", engine.NavCatalogHandler(host))
		protected.Get("/api/apps/menu", appsMenuSettingsHandler)
		protected.Get("/api/apps/{app}/icon", engine.AppIconHandler)
		protected.Get("/api/keymap", engine.KeymapCatalogHandler(host))
	})

	r.Handle("/static/*", http.StripPrefix("/static/", http.FileServer(http.Dir("static"))))
	r.Get("/favicon.ico", func(w http.ResponseWriter, req *http.Request) {
		http.ServeFile(w, req, "static/icon.ico")
	})

	r.Handle("/app", http.RedirectHandler(DefaultLanding, http.StatusMovedPermanently))
	r.Get("/app/", http.RedirectHandler(DefaultLanding, http.StatusFound).ServeHTTP)
	if module.DevMode() {
		r.Handle("/app/*", module.SPADevProxy(module.ViteDevOrigin))
	} else {
		spa := module.SPA("internal/spa/dist")
		r.Handle("/app/*", http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			req.URL.Path = strings.TrimPrefix(req.URL.Path, "/app")
			if req.URL.Path == "" {
				req.URL.Path = "/"
			}
			spa.ServeHTTP(w, req)
		}))
	}

	return nil
}

func appsMenuSettingsHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(config.AppsMenu())
}
