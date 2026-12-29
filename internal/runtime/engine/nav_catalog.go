package engine

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"

	"github.com/go-chi/chi/v5"
)

// NavCatalogHandler serves GET /api/apps with shell-nav ACL filtering.
func NavCatalogHandler(host *module.Host) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		entries := host.NavEntries()
		filtered, err := FilterShellNav(r.Context(), host, entries)
		if err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(filtered)
	}
}

// AppIconHandler serves GET /api/apps/{app}/icon for apps whose icon is a
// custom PNG/SVG file inside the app directory.
func AppIconHandler(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "app")
	spec, err := appspec.LoadApp(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	iconPath, err := appspec.IconFilePath(filepath.Join("apps", name), spec.Icon)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(iconPath)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil || !stat.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	contentType := "image/png"
	if strings.EqualFold(filepath.Ext(iconPath), ".svg") {
		contentType = "image/svg+xml"
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeContent(w, r, filepath.Base(iconPath), stat.ModTime(), f)
}
