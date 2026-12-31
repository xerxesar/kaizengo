package dbmanager

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	"kaizengo/internal/runtime/demo"

	"golang.org/x/sync/singleflight"
)

const ClientDBCookie = "kg_db"

// Platform is a fully built application stack for one database.
type Platform struct {
	Handler http.Handler
	Host    *module.Host
}

// PlatformBuilder builds the full platform for a DSN.
type PlatformBuilder func(ctx context.Context, dsn string) (*Platform, error)

// BootstrapHandler redirects browser traffic to the database manager.
func BootstrapHandler() http.Handler {
	redir := http.RedirectHandler("/web/database/manager", http.StatusFound)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		redir.ServeHTTP(w, r)
	})
}

// Runtime owns the catalog and a pool of platforms keyed by database name.
// Each request is dispatched to the platform named by the kg_db cookie.
type Runtime struct {
	Store    *Store
	Build    PlatformBuilder
	Admin    func() *Admin
	sessions *sessionStore

	// seedDemo populates a freshly created database; tests can replace it.
	seedDemo func(ctx context.Context, host *module.Host, scale string) (demo.Report, error)

	mu     sync.Mutex
	plats  map[string]*Platform
	closed bool
	sf     singleflight.Group
}

// NewRuntime wires the catalog and platform builder.
func NewRuntime(store *Store, build PlatformBuilder) *Runtime {
	rt := &Runtime{
		Store:    store,
		Build:    build,
		sessions: newSessionStore(),
		plats:    map[string]*Platform{},
	}
	rt.Admin = func() *Admin {
		dsn, err := store.AdminDSN()
		if err != nil {
			return NewAdmin("")
		}
		return NewAdmin(dsn)
	}
	rt.seedDemo = func(ctx context.Context, host *module.Host, scale string) (demo.Report, error) {
		orgID, userID, err := demo.AdminIdentity(ctx, host, "")
		if err != nil {
			return demo.Report{}, err
		}
		report, err := demo.Run(ctx, host, demo.Options{OrgID: orgID, UserID: userID, Scale: scale})
		if err != nil {
			return report, err
		}
		if report.HasErrors() {
			return report, fmt.Errorf("%s", report.ErrorSummary())
		}
		return report, nil
	}
	return rt
}

// LoadedNames returns databases whose platforms are currently built.
func (rt *Runtime) LoadedNames() []string {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	names := make([]string, 0, len(rt.plats))
	for name := range rt.plats {
		names = append(names, name)
	}
	return names
}

// Host returns the built platform host for name, if loaded.
func (rt *Runtime) Host(name string) *module.Host {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	p := rt.plats[name]
	if p == nil {
		return nil
	}
	return p.Host
}

// Shutdown stops every loaded platform and prevents in-flight builds from
// being cached afterward.
func (rt *Runtime) Shutdown(ctx context.Context) {
	rt.mu.Lock()
	rt.closed = true
	plats := rt.plats
	rt.plats = map[string]*Platform{}
	rt.mu.Unlock()
	for _, p := range plats {
		shutdownPlatform(ctx, p)
	}
}

// Release shuts down one database's platform so its connections close.
func (rt *Runtime) Release(ctx context.Context, name string) {
	rt.mu.Lock()
	p := rt.plats[name]
	delete(rt.plats, name)
	rt.mu.Unlock()
	shutdownPlatform(ctx, p)
}

// UseDatabase builds (or reuses) the platform for name. It does not affect other databases.
func (rt *Runtime) UseDatabase(ctx context.Context, name string) error {
	_, err := rt.ensure(ctx, name)
	return err
}

// ServeHTTP dispatches to the platform selected by the kg_db cookie.
// A missing cookie is filled from the catalog default.
func (rt *Runtime) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := ClientDBFromRequest(r)
	if name == "" {
		name = rt.Store.Default()
		if name != "" && rt.Store.HasDatabase(name) {
			SetClientDBCookie(w, name)
		}
	}
	if name == "" || !rt.Store.HasDatabase(name) {
		BootstrapHandler().ServeHTTP(w, r)
		return
	}
	plat, err := rt.ensure(r.Context(), name)
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
	plat.Handler.ServeHTTP(w, r)
}

func (rt *Runtime) ensure(ctx context.Context, name string) (*Platform, error) {
	if err := ValidateDBName(name); err != nil {
		return nil, err
	}
	if !rt.Store.HasDatabase(name) {
		return nil, errNotRegistered(name)
	}
	if p := rt.lookup(name); p != nil {
		return p, nil
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	// The build is shared across callers, so it must not inherit the first
	// caller's cancellation. A detached, bounded context keeps one build in
	// flight even when the request that started it disconnects.
	wait := rt.sf.DoChan(name, func() (result any, resultErr error) {
		defer func() {
			if recovered := recover(); recovered != nil {
				result = nil
				resultErr = fmt.Errorf("build platform %q: %v", name, recovered)
			}
		}()
		if p := rt.lookup(name); p != nil {
			return p, nil
		}
		dsn, err := rt.Store.DatabaseDSN(name)
		if err != nil {
			return nil, err
		}
		buildCtx, cancel := context.WithTimeout(context.Background(), config.PlatformBuildTimeout())
		defer cancel()
		plat, err := rt.Build(buildCtx, dsn)
		if err != nil {
			return nil, err
		}
		rt.mu.Lock()
		defer rt.mu.Unlock()
		if rt.closed {
			go shutdownPlatform(context.Background(), plat)
			return nil, fmt.Errorf("platform runtime closed")
		}
		if existing := rt.plats[name]; existing != nil {
			go shutdownPlatform(context.Background(), plat)
			return existing, nil
		}
		rt.plats[name] = plat
		return plat, nil
	})
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case built := <-wait:
		if built.Err != nil {
			return nil, built.Err
		}
		return built.Val.(*Platform), nil
	}
}

func (rt *Runtime) lookup(name string) *Platform {
	rt.mu.Lock()
	defer rt.mu.Unlock()
	return rt.plats[name]
}

func shutdownPlatform(ctx context.Context, p *Platform) {
	if p == nil || p.Host == nil {
		return
	}
	shutdownCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	_ = module.Shutdown(shutdownCtx, p.Host)
}

// ClientDBFromRequest reads the client DB cookie.
func ClientDBFromRequest(r *http.Request) string {
	c, err := r.Cookie(ClientDBCookie)
	if err != nil || c == nil {
		return ""
	}
	return strings.TrimSpace(c.Value)
}

// SetClientDBCookie writes the client DB preference cookie.
func SetClientDBCookie(w http.ResponseWriter, name string) {
	http.SetCookie(w, &http.Cookie{
		Name:     ClientDBCookie,
		Value:    name,
		Path:     "/",
		HttpOnly: false, // SPA also mirrors this in localStorage
		SameSite: http.SameSiteLaxMode,
		MaxAge:   365 * 24 * 60 * 60,
	})
}

// ClearClientDBCookie clears the client DB preference cookie.
func ClearClientDBCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     ClientDBCookie,
		Value:    "",
		Path:     "/",
		HttpOnly: false,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

func errNotRegistered(name string) error {
	return &apiError{status: http.StatusBadRequest, msg: "database \"" + name + "\" not registered"}
}
