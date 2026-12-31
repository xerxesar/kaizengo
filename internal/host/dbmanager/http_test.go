package dbmanager

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

func TestHTTPSetupLoginAndGate(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "databases.json")
	store, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	rt := NewRuntime(store, func(ctx context.Context, dsn string) (*Platform, error) {
		return &Platform{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok:" + dsn))
		})}, nil
	})

	r := chi.NewRouter()
	rt.Mount(r)

	res := httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/web/database/status", nil))
	if res.Code != http.StatusOK {
		t.Fatalf("status code %d: %s", res.Code, res.Body.String())
	}
	var st map[string]any
	if err := json.Unmarshal(res.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st["needs_setup"] != true {
		t.Fatalf("expected needs_setup: %#v", st)
	}

	body := bytes.NewBufferString(`{"password":"master-secret"}`)
	req := httptest.NewRequest(http.MethodPost, "/web/database/setup", body)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("setup code %d: %s", res.Code, res.Body.String())
	}
	cookie := res.Result().Cookies()
	if len(cookie) == 0 {
		t.Fatal("expected session cookie after setup")
	}

	// Without cookie, status is locked (no database list).
	res = httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/web/database/status", nil))
	_ = json.Unmarshal(res.Body.Bytes(), &st)
	if st["needs_setup"] != false || st["unlocked"] != false {
		t.Fatalf("expected locked status: %#v", st)
	}
	if _, ok := st["databases"]; ok {
		t.Fatalf("databases should be hidden when locked: %#v", st)
	}

	// List requires session.
	res = httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/web/database/list", nil))
	if res.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for list, got %d", res.Code)
	}

	// Login issues cookie.
	body = bytes.NewBufferString(`{"password":"master-secret"}`)
	req = httptest.NewRequest(http.MethodPost, "/web/database/login", body)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("login %d: %s", res.Code, res.Body.String())
	}
	var loginCookie *http.Cookie
	for _, c := range res.Result().Cookies() {
		if c.Name == managerCookie {
			loginCookie = c
		}
	}
	if loginCookie == nil {
		t.Fatal("expected manager cookie")
	}

	req = httptest.NewRequest(http.MethodGet, "/web/database/status", nil)
	req.AddCookie(loginCookie)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, req)
	_ = json.Unmarshal(res.Body.Bytes(), &st)
	if st["unlocked"] != true {
		t.Fatalf("expected unlocked: %#v", st)
	}

	t.Setenv("KaizenGo_POSTGRES_DSN", "")
	res = httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/web/database/server", nil))
	if res.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for server stats, got %d", res.Code)
	}

	req = httptest.NewRequest(http.MethodGet, "/web/database/server", nil)
	req.AddCookie(loginCookie)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("server stats %d: %s", res.Code, res.Body.String())
	}
	var stats ServerStats
	if err := json.Unmarshal(res.Body.Bytes(), &stats); err != nil {
		t.Fatal(err)
	}
	if stats.NumCPU < 1 || stats.Goroutines < 1 || stats.GoVersion == "" {
		t.Fatalf("stats: %+v", stats)
	}
	if stats.Platforms == nil {
		t.Fatal("platforms should be an array")
	}
	if stats.Postgres != nil || stats.PostgresError == "" {
		t.Fatalf("expected postgres error without DSN: %+v", stats)
	}

	res = httptest.NewRecorder()
	r.ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/web/database/manager", nil))
	if res.Code != http.StatusOK {
		t.Fatalf("manager UI %d", res.Code)
	}
	if ct := res.Header().Get("Content-Type"); ct == "" || !strings.Contains(ct, "text/html") {
		t.Fatalf("content-type: %s", ct)
	}
	html := res.Body.String()
	if !strings.Contains(html, `data-nav="databases"`) || !strings.Contains(html, `data-nav="server"`) || !strings.Contains(html, `id="load-strip"`) {
		t.Fatal("manager UI missing sidebar or server load stats")
	}
	for _, want := range []string{`id="wizard"`, `id="wiz-scale"`, `Fill with demo data`, `wiz-step-4`} {
		if !strings.Contains(html, want) {
			t.Fatalf("manager UI missing create wizard markup %q", want)
		}
	}
}

func TestCreateRejectsInvalidDemoScaleBeforeDatabaseCreation(t *testing.T) {
	dir := t.TempDir()
	store, err := OpenStore(filepath.Join(dir, "databases.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SetupMasterPassword("master"); err != nil {
		t.Fatal(err)
	}
	rt := NewRuntime(store, func(context.Context, string) (*Platform, error) {
		t.Fatal("build should not be called for invalid demo scale")
		return nil, nil
	})
	r := chi.NewRouter()
	rt.Mount(r)

	body := bytes.NewBufferString(`{"password":"master"}`)
	login := httptest.NewRequest(http.MethodPost, "/web/database/login", body)
	res := httptest.NewRecorder()
	r.ServeHTTP(res, login)
	var c *http.Cookie
	for _, x := range res.Result().Cookies() {
		if x.Name == managerCookie {
			c = x
		}
	}
	if c == nil {
		t.Fatal("login cookie missing")
	}

	create := httptest.NewRequest(http.MethodPost, "/web/database/create",
		bytes.NewBufferString(`{"name":"demo_bad","demo":true,"demo_scale":"bogus"}`))
	create.AddCookie(c)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, create)
	if res.Code != http.StatusBadRequest || !strings.Contains(res.Body.String(), "unknown scale") {
		t.Fatalf("invalid demo scale response = %d %s", res.Code, res.Body.String())
	}
}

func TestHTTPImportMissingDB(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "databases.json")
	store, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SetupMasterPassword("master"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("KaizenGo_POSTGRES_DSN", "postgres://nobody:x@127.0.0.1:1/ghost?sslmode=disable")

	rt := NewRuntime(store, func(ctx context.Context, dsn string) (*Platform, error) {
		return &Platform{Handler: http.NotFoundHandler()}, nil
	})
	r := chi.NewRouter()
	rt.Mount(r)

	// Unlock first.
	body := bytes.NewBufferString(`{"password":"master"}`)
	req := httptest.NewRequest(http.MethodPost, "/web/database/login", body)
	res := httptest.NewRecorder()
	r.ServeHTTP(res, req)
	var c *http.Cookie
	for _, x := range res.Result().Cookies() {
		if x.Name == managerCookie {
			c = x
		}
	}
	if c == nil {
		t.Fatal("login cookie missing")
	}

	body = bytes.NewBufferString(`{"name":"ghost_db"}`)
	req = httptest.NewRequest(http.MethodPost, "/web/database/import", body)
	req.AddCookie(c)
	res = httptest.NewRecorder()
	r.ServeHTTP(res, req)
	if res.Code == http.StatusOK {
		t.Fatalf("expected import failure, got %s", res.Body.String())
	}
}

func TestHTTPUseRebuild(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "databases.json")
	t.Setenv("KaizenGo_POSTGRES_DSN", "postgres://u:p@localhost:6432/kaizengo?sslmode=disable")
	store, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.SetupMasterPassword("master"); err != nil {
		t.Fatal(err)
	}
	if !store.HasDatabase("demo") {
		if err := store.AddDatabase("demo", true); err != nil {
			t.Fatal(err)
		}
	}

	built := 0
	rt := NewRuntime(store, func(ctx context.Context, dsn string) (*Platform, error) {
		built++
		got := dsn
		return &Platform{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte("platform:" + got))
		})}, nil
	})
	r := chi.NewRouter()
	rt.Mount(r)
	r.NotFound(rt.ServeHTTP)
	r.MethodNotAllowed(rt.ServeHTTP)

	body := bytes.NewBufferString(`{"name":"demo"}`)
	req := httptest.NewRequest(http.MethodPost, "/web/database/use", body)
	res := httptest.NewRecorder()
	r.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("use %d: %s", res.Code, res.Body.String())
	}
	if built != 1 {
		t.Fatalf("expected 1 rebuild, got %d", built)
	}
	if !containsName(rt.LoadedNames(), "demo") {
		t.Fatalf("loaded=%v", rt.LoadedNames())
	}
	var useCookie *http.Cookie
	for _, c := range res.Result().Cookies() {
		if c.Name == ClientDBCookie {
			useCookie = c
		}
	}
	if useCookie == nil || useCookie.Value != "demo" {
		t.Fatalf("expected kg_db cookie, got %#v", useCookie)
	}

	res = httptest.NewRecorder()
	bare := httptest.NewRequest(http.MethodGet, "/anything", nil)
	r.ServeHTTP(res, bare)
	if !strings.Contains(res.Body.String(), "/kaizengo") {
		t.Fatalf("default db body=%q", res.Body.String())
	}
	var defCookie *http.Cookie
	for _, c := range res.Result().Cookies() {
		if c.Name == ClientDBCookie {
			defCookie = c
		}
	}
	if defCookie == nil || defCookie.Value != "kaizengo" {
		t.Fatalf("default cookie %#v", defCookie)
	}

	res = httptest.NewRecorder()
	with := httptest.NewRequest(http.MethodGet, "/anything", nil)
	with.AddCookie(useCookie)
	r.ServeHTTP(res, with)
	if res.Body.String() != "platform:postgres://u:p@localhost:6432/demo?sslmode=disable" && !strings.Contains(res.Body.String(), "/demo") {
		t.Fatalf("dispatch body=%q", res.Body.String())
	}

	if err := store.AddDatabase("other", true); err != nil {
		t.Fatal(err)
	}
	res = httptest.NewRecorder()
	other := httptest.NewRequest(http.MethodGet, "/anything", nil)
	other.AddCookie(&http.Cookie{Name: ClientDBCookie, Value: "other"})
	r.ServeHTTP(res, other)
	if !strings.Contains(res.Body.String(), "/other") {
		t.Fatalf("other db body=%q", res.Body.String())
	}
	if built != 3 {
		t.Fatalf("expected 3 builds, got %d", built)
	}
	// First client's platform stays loaded.
	res = httptest.NewRecorder()
	again := httptest.NewRequest(http.MethodGet, "/anything", nil)
	again.AddCookie(useCookie)
	r.ServeHTTP(res, again)
	if !strings.Contains(res.Body.String(), "/demo") {
		t.Fatalf("demo still %q", res.Body.String())
	}
	if built != 3 {
		t.Fatalf("demo rebuilt, builds=%d", built)
	}
}

func containsName(names []string, want string) bool {
	for _, n := range names {
		if n == want {
			return true
		}
	}
	return false
}
