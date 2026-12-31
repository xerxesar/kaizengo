package main

import (
	"context"
	"fmt"
	"log"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "kaizengo/apps"
	authsvc "kaizengo/apps/auth"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/dbmanager"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	_ "kaizengo/internal/platform/drivers"
	"kaizengo/internal/platform/job"
	"kaizengo/internal/platform/postgres"
	"kaizengo/internal/platform/workflow"
	"kaizengo/internal/plugin"
	"kaizengo/internal/runtime/ai"
	"kaizengo/internal/runtime/engine"
	app "kaizengo/internal/runtime/install"
	"kaizengo/internal/runtime/shell"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

func main() {
	// Load database catalog (list of dbs, master password, etc)
	store, err := dbmanager.OpenStore(config.DatabasesConfigPath())
	if err != nil {
		log.Fatalf("db catalog: %v", err)
	}

	// Create and configure Chi http router
	root := chi.NewRouter()
	root.Use(middleware.Logger)
	root.Use(middleware.Recoverer)

	rt := dbmanager.NewRuntime(store, buildPlatform)

	rt.Mount(root)
	if module.DevMode() {
		root.Get("/dev/platform", rt.HandleDevPlatform)
	}
	// Unmatched paths (/, /app, /auth, …) go to the platform for this request's kg_db cookie.
	// Do not use Handle("/*") — it can shadow /web/database on some chi trees.
	root.NotFound(rt.ServeHTTP)
	root.MethodNotAllowed(rt.ServeHTTP)

	addr := envOr("ADDR", ":8080")
	log.Printf("listening on %s (per-request database from kg_db cookie)", addr)

	srv := &http.Server{Addr: addr, Handler: root}
	go func() {
		sig := make(chan os.Signal, 1)
		signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
		<-sig
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		rt.Shutdown(shutdownCtx)
		_ = srv.Shutdown(shutdownCtx)
	}()
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func buildPlatform(ctx context.Context, dsn string) (_ *dbmanager.Platform, err error) {
	r := chi.NewRouter()
	host := module.NewHost(r, slog.Default())

	db, err := postgres.Connect(ctx, dsn)
	if err != nil {
		return nil, err
	}
	postgres.Attach(host, db)
	// One defer owns cleanup for every failure and panic path after the pool
	// exists, including background tickers started by apps during Load.
	defer func() {
		if recovered := recover(); recovered != nil {
			err = fmt.Errorf("build platform: %v", recovered)
		}
		if err == nil {
			return
		}
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = module.Shutdown(shutdownCtx, host)
		db.Close()
	}()

	r.Use(postgres.Middleware(db))
	r.Use(auth.SessionMiddleware(func(sessionID string) (*auth.Principal, error) {
		raw, ok := host.Lookup(authsvc.Name)
		if !ok {
			return nil, auth.ErrUnauthenticated
		}
		svc, ok := raw.(*authsvc.Service)
		if !ok {
			return nil, auth.ErrUnauthenticated
		}
		return svc.ValidateSession(sessionID)
	}))

	store, err := app.OpenInstalledStore(ctx, db.Pool())
	if err != nil {
		return nil, err
	}
	mgr := engine.NewManager(host, module.Default, store)
	host.Provide(engine.ManagerKey, mgr)

	// Compiled apps resolve their stored domain layers during Setup.
	domains, err := app.OpenDomainStore(ctx, db.Pool())
	if err != nil {
		return nil, err
	}
	doms := engine.NewDomains(host, module.Default, domains)
	host.Provide(engine.DomainsKey, doms)

	wanted, err := mgr.Wanted(ctx, module.ParseAppList(os.Getenv("KaizenGo_APPS")))
	if err != nil {
		return nil, err
	}
	if err := module.Load(host, module.Default, wanted); err != nil {
		return nil, err
	}
	if err := mgr.SyncLoaded(ctx); err != nil {
		return nil, err
	}

	shell.RegisterPlatformGraphQL(host)
	engine.RegisterPlatformAPI(host, doms)
	shell.Register(host)
	ai.MountHTTP(host)
	if err := shell.MountHTTP(host); err != nil {
		return nil, err
	}
	if err := doms.LoadAll(ctx); err != nil {
		return nil, err
	}
	if _, err := job.Open(ctx, host); err != nil {
		return nil, err
	}
	if _, err := workflow.Open(ctx, host); err != nil {
		return nil, err
	}

	plugins := plugin.NewManager(host, doms)
	host.Provide(plugin.ManagerKey, plugins)
	plugin.Register(host, plugins)
	host.OnStop(func(context.Context) error {
		plugins.Stop()
		return nil
	})
	plugins.Start(ctx, plugin.PathsFromEnv())

	r.Get("/apps", module.AppsHandler(host))

	host.Log.Info("platform ready", "apps", appNames(host))
	return &dbmanager.Platform{Handler: r, Host: host}, nil
}

func appNames(host *module.Host) []string {
	names := make([]string, len(host.Loaded))
	for i, m := range host.Loaded {
		names[i] = m.Name
	}
	return names
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
