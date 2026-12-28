package website

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"kaizengo/internal/domain/appspec"
)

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
