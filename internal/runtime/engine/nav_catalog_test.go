package engine

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestAppIconHandlerServesCustomIcon(t *testing.T) {
	root := t.TempDir()
	appDir := filepath.Join(root, "apps", "demo")
	if err := os.MkdirAll(filepath.Join(appDir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile := func(path, content string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	writeFile(filepath.Join(appDir, "app.yaml"), "name: demo\ntitle: Demo\nsummary: Demo app\nicon: assets/icon.svg\n")
	writeFile(filepath.Join(appDir, "assets", "icon.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>")
	// A Lucide app has no custom image to serve.
	lucideDir := filepath.Join(root, "apps", "glyph")
	if err := os.MkdirAll(lucideDir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(filepath.Join(lucideDir, "app.yaml"), "name: glyph\ntitle: Glyph\nsummary: Glyph app\nicon: Sparkles\n")
	t.Chdir(root)

	r := chi.NewRouter()
	r.Get("/api/apps/{app}/icon", AppIconHandler)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/apps/demo/icon", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (%s)", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "image/svg+xml" {
		t.Errorf("Content-Type = %q, want image/svg+xml", got)
	}
	if got := rec.Body.String(); got != "<svg xmlns=\"http://www.w3.org/2000/svg\"/>" {
		t.Errorf("body = %q", got)
	}

	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/apps/glyph/icon", nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("lucide icon status = %d, want 404", rec.Code)
	}
}
