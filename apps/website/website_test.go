package website

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/engine"
)

func TestSiteBasePath(t *testing.T) {
	if got := siteBasePath("kaizengo", false); got != "/s/kaizengo" {
		t.Fatalf("subpath base = %q", got)
	}
	if got := siteBasePath("kaizengo", true); got != "/" {
		t.Fatalf("root base = %q", got)
	}
	if got := siteBasePath("", false); got != "/" {
		t.Fatalf("empty slug base = %q", got)
	}
}

func TestRootBuiltDistPortableServing(t *testing.T) {
	base := t.TempDir()
	html := `<!DOCTYPE html><html><head><link rel="stylesheet" href="/_next/static/app.css"></head><body><script src="/_next/static/app.js"></script></body></html>`
	if err := os.WriteFile(filepath.Join(base, "index.html"), []byte(html), 0o644); err != nil {
		t.Fatal(err)
	}
	distBuildCache.Delete(base)
	if !rootBuiltDist(base) {
		t.Fatal("expected root-built dist detection")
	}

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://platform.local/s/demo/", nil)
	serveRootDistFile(rec, req, filepath.Join(base, "index.html"), "demo", "text/html; charset=utf-8")
	body := rec.Body.String()
	for _, want := range []string{
		`href="/s/demo/_next/static/app.css"`,
		`src="/s/demo/_next/static/app.js"`,
		`window.__KG_BASE_PATH__="/s/demo"`,
		`window.TURBOPACK_CHUNK_BASE_PATH="/s/demo/_next/"`,
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("rewritten HTML missing %q:\n%s", want, body)
		}
	}

	js := `const base = "/_next/" + chunk;`
	jsPath := filepath.Join(base, "app.js")
	if err := os.WriteFile(jsPath, []byte(js), 0o644); err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "http://platform.local/s/demo/_next/static/app.js", nil)
	serveRootDistFile(rec, req, jsPath, "demo", "text/javascript; charset=utf-8")
	if got := rec.Body.String(); got != `const base = "/s/demo/_next/" + chunk;` {
		t.Fatalf("rewritten JS = %q", got)
	}

	sub := t.TempDir()
	if err := os.WriteFile(filepath.Join(sub, "index.html"), []byte(`<link href="/s/demo/_next/static/app.css">`), 0o644); err != nil {
		t.Fatal(err)
	}
	distBuildCache.Delete(sub)
	if rootBuiltDist(sub) {
		t.Fatal("subpath-built dist must not be detected as root-built")
	}
}

func TestJSONBFieldColumnType(t *testing.T) {
	f := appspec.FieldSpec{Name: "data", Type: "jsonb"}
	if ft := f.CanonicalType(); ft != appspec.TypeJSONB {
		t.Fatalf("expected jsonb, got %s", ft)
	}
	if !f.Column() {
		t.Fatal("jsonb field must be column")
	}
	if !f.Stored() {
		t.Fatal("jsonb field must be stored")
	}
}

func TestAppSpecParses(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatalf("app.yaml load: %v", err)
	}
	if spec.Name != "website" {
		t.Fatalf("app name = %q", spec.Name)
	}
	if len(spec.Views) == 0 {
		t.Fatal("expected staff views for the website app")
	}
	if len(spec.Models) == 0 {
		t.Fatal("expected models")
	}
	foundDomain := false
	foundPublished := false
	foundCategory := false
	foundTag := false
	foundAuthor := false
	for _, m := range spec.Models {
		if m.Name == "site" {
			for _, f := range m.Fields {
				if f.Name == "domain" {
					foundDomain = true
				}
			}
		}
		if m.Name == "published_content" {
			foundPublished = true
		}
		if m.Name == "category" {
			foundCategory = true
		}
		if m.Name == "tag" {
			foundTag = true
		}
		if m.Name == "page" {
			for _, f := range m.Fields {
				if f.Name == "author" && f.Readonly && f.CanonicalType() == appspec.TypeMany2One && f.Relation == "identity.user" {
					foundAuthor = true
				}
			}
		}
	}
	if !foundDomain {
		t.Fatal("site model must declare a domain field for custom host resolution")
	}
	if !foundPublished {
		t.Fatal("published_content model missing")
	}
	if !foundCategory || !foundTag {
		t.Fatal("category and tag models are required")
	}
	if !foundAuthor {
		t.Fatal("page author must be a readonly many2one relation to identity.user")
	}
}

func TestSiteSlugIndex(t *testing.T) {
	spec, err := appspec.Parse([]byte(`
name: website
title: Website
summary: CMS
models:
  - name: site
    fields:
      - name: slug
        type: string
        unique: true
    indexes:
      - name: site_slug_idx
        fields: [slug]
        unique: true
`))
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Models[0].Indexes) != 1 {
		t.Fatalf("expected 1 index, got %d", len(spec.Models[0].Indexes))
	}
	if !spec.Models[0].Indexes[0].Unique {
		t.Fatal("site_slug_idx must be unique")
	}
}

func TestProxyRequestForwardsPathAndHost(t *testing.T) {
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Seen-Path", r.URL.Path)
		w.Header().Set("X-Seen-Host", r.Host)
		_, _ = w.Write([]byte("ok"))
	}))
	defer backend.Close()

	req := httptest.NewRequest(http.MethodGet, "http://platform.local:8080/s/kaizengo/about?x=1", nil)
	req.Host = "platform.local:8080"
	rec := httptest.NewRecorder()
	(&distHandlers{}).proxyRequest(rec, req, backend.URL)

	if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
		t.Fatalf("proxy response = %d %q", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("X-Seen-Path"); got != "/s/kaizengo/about" {
		t.Fatalf("path = %q", got)
	}
	if got := rec.Header().Get("X-Seen-Host"); got != "platform.local:8080" {
		t.Fatalf("host = %q", got)
	}
}

func TestWebsiteKaizenSeedsParse(t *testing.T) {
	sites := []string{"boilerplate"}
	// The demo and KaizenGo websites are maintained outside this repo; include
	// them when the sibling websites directory is available locally.
	for _, name := range []string{"kaizengo", "demo"} {
		dir := filepath.Join("..", "..", "..", "kaizengo-websites", name)
		if _, err := os.Stat(filepath.Join(dir, "public", "kaizen-seed.json")); err == nil {
			sites = append(sites, dir)
		}
	}
	for _, site := range sites {
		raw, err := os.ReadFile(site + "/public/kaizen-seed.json")
		if err != nil {
			t.Fatalf("%s: read seed file: %v", site, err)
		}
		var doc siteSeedDocument
		if err := json.Unmarshal(raw, &doc); err != nil {
			t.Fatalf("%s: parse seed file: %v", site, err)
		}
		if doc.Site["theme"] == nil {
			t.Fatalf("%s: seed site options must include theme", site)
		}
		if len(doc.Pages) == 0 || len(doc.Posts) == 0 || len(doc.Categories) == 0 || len(doc.Tags) == 0 {
			t.Fatalf("%s: seed should define pages, posts, categories and tags (pages=%d posts=%d categories=%d tags=%d)", site, len(doc.Pages), len(doc.Posts), len(doc.Categories), len(doc.Tags))
		}
		for _, page := range doc.Pages {
			if page.Slug == "" || page.Title == "" {
				t.Fatalf("%s: seed page missing slug/title: %#v", site, page)
			}
			if _, err := seedJSONValue(page.Layout, `{"schemaVersion":3,"root":{"props":{}},"content":[]}`); err != nil {
				t.Fatalf("%s: seed page %s invalid layout: %v", site, page.Slug, err)
			}
		}
		for _, post := range doc.Posts {
			if post.Slug == "" || post.Title == "" || post.Type == "" {
				t.Fatalf("%s: seed post missing slug/title/type: %#v", site, post)
			}
		}
	}
}

func TestLoadSeedBytesFromDist(t *testing.T) {
	root := t.TempDir()
	t.Setenv("WEBSITE_DIST_DIR", root)
	base := filepath.Join(root, "org1", "site1")
	if err := os.MkdirAll(base, 0o755); err != nil {
		t.Fatal(err)
	}
	want := `{"version":1}`
	if err := os.WriteFile(filepath.Join(base, "kaizen-seed.json"), []byte(want), 0o644); err != nil {
		t.Fatal(err)
	}
	site := engine.Record{"orgId": "org1", "id": "site1", "slug": "demo", "distVersion": int64(1), "serveMode": "dist"}
	raw, err := loadSeedBytesForSite(site)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != want {
		t.Fatalf("seed = %q", string(raw))
	}
}

func TestLoadSeedBytesFromProxy(t *testing.T) {
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/s/demo/kaizen-seed.json" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"version":1,"proxy":true}`))
	}))
	defer backend.Close()
	site := engine.Record{"slug": "demo", "serveMode": "proxy", "proxyUrl": backend.URL}
	raw, err := loadSeedBytesForSite(site)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != `{"version":1,"proxy":true}` {
		t.Fatalf("seed = %q", string(raw))
	}
}
