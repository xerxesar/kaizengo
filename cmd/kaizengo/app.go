package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/go-chi/chi/v5"

	_ "kaizengo/apps"
	"kaizengo/internal/host/dbmanager"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/postgres"
	"kaizengo/internal/runtime/engine"
	app "kaizengo/internal/runtime/install"
)

// runApp is local app management against a database directly (no HTTP
// server, no login): it builds a host over the target DB, loads apps in
// degraded mode (a broken app is recorded, not fatal), and runs the same
// engine.Manager install/upgrade the web appman uses. This is the repair
// path when login itself depends on a broken app (e.g. identity not yet
// upgraded):  kaizengo app upgrade identity
func runApp(args []string) error {
	fs := flag.NewFlagSet("app", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	dbName := fs.String("db", "", "database name from the catalog (default: catalog default)")
	dsnFlag := fs.String("dsn", "", "postgres DSN (default: KaizenGo_POSTGRES_DSN or catalog)")
	force := fs.Bool("force", false, "upgrade: take code on domain conflicts")
	acceptDrift := fs.Bool("accept-drift", false, "upgrade: accept migration-file drift without re-running SQL")
	fs.Usage = func() {
		fmt.Fprintf(os.Stderr, `Usage:
  kaizengo app [--db NAME|--dsn DSN] list
  kaizengo app [--db NAME|--dsn DSN] install <name>
  kaizengo app [--db NAME|--dsn DSN] upgrade <name> [--force] [--accept-drift]

Flags (before the verb):
`)
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		return err
	}
	rest := fs.Args()
	if len(rest) == 0 {
		fs.Usage()
		return fmt.Errorf("expected list, install, or upgrade")
	}
	verb, verbArgs := rest[0], rest[1:]

	dsn, err := resolveAppDSN(*dbName, *dsnFlag)
	if err != nil {
		return err
	}
	ctx := context.Background()
	host, mgr, closeFn, err := buildAppHost(ctx, dsn)
	if err != nil {
		return err
	}
	defer closeFn()

	// Any app that failed to load is reported, then the requested
	// operation still runs (upgrade applies migrations first, then
	// retries that app's Setup/Mount).
	for _, f := range host.Failed {
		fmt.Fprintf(os.Stderr, "warning: app %q failed to load: %s\n", f.Name, f.Err)
	}

	switch verb {
	case "list":
		infos, err := mgr.Apps(ctx)
		if err != nil {
			return err
		}
		w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		fmt.Fprintln(w, "NAME\tSTATUS\tLOADED\tINSTALLED\tCODE\tLOAD ERROR")
		for _, info := range infos {
			installed := "-"
			if info.Installed {
				installed = info.InstalledVersion
			}
			fmt.Fprintf(w, "%s\t%s\t%v\t%s\t%s\t%s\n", info.Name, info.Lane(), info.Loaded, installed, info.Version, info.LoadError)
		}
		return w.Flush()
	case "install", "upgrade":
		if len(verbArgs) != 1 {
			return fmt.Errorf("usage: kaizengo app %s <name>", verb)
		}
		name := verbArgs[0]
		var info *engine.AppInfo
		if verb == "install" {
			info, err = mgr.Install(ctx, name)
		} else {
			info, err = mgr.UpgradeWith(ctx, name, engine.UpgradeOptions{Force: *force, AcceptDrift: *acceptDrift})
		}
		if err != nil {
			return err
		}
		fmt.Printf("%s %s: status=%s loaded=%v installed=%s code=%s loadError=%s\n",
			verb, name, info.Lane(), info.Loaded, info.InstalledVersion, info.Version, info.LoadError)
		if info.Lane() == "conflict" {
			fmt.Fprintln(os.Stderr, "note: app is in conflict/blocked state — see `kaizengo app list`")
		}
		return nil
	default:
		return fmt.Errorf("unknown app verb %q (list|install|upgrade)", verb)
	}
}

func resolveAppDSN(dbName, dsnFlag string) (string, error) {
	if strings.TrimSpace(dsnFlag) != "" {
		return dsnFlag, nil
	}
	if dsn := config.PostgresDSN(); strings.TrimSpace(dsn) != "" {
		return dsn, nil
	}
	store, err := dbmanager.OpenStore(config.DatabasesConfigPath())
	if err != nil {
		return "", fmt.Errorf("database catalog %s: %w (pass --dsn or --db)", config.DatabasesConfigPath(), err)
	}
	name := dbName
	if name == "" {
		name = store.Default()
	}
	if name == "" {
		return "", fmt.Errorf("no --db given and catalog %s has no default database", config.DatabasesConfigPath())
	}
	dsn, err := store.DatabaseDSN(name)
	if err != nil {
		return "", err
	}
	return dsn, nil
}

// buildAppHost wires the minimal host engine.Manager needs: postgres pool,
// install/domain stores, and a chi router for app Mount routes. Jobs,
// workflows, plugins, and HTTP serving are server-only and skipped.
func buildAppHost(ctx context.Context, dsn string) (*module.Host, *engine.Manager, func(), error) {
	host := module.NewHost(chi.NewRouter(), nil)
	db, err := postgres.Connect(ctx, dsn)
	if err != nil {
		return nil, nil, nil, err
	}
	closeFn := func() { _ = module.Shutdown(ctx, host); db.Close() }
	postgres.Attach(host, db)

	store, err := app.OpenInstalledStore(ctx, db.Pool())
	if err != nil {
		closeFn()
		return nil, nil, nil, err
	}
	mgr := engine.NewManager(host, module.Default, store)
	host.Provide(engine.ManagerKey, mgr)

	domains, err := app.OpenDomainStore(ctx, db.Pool())
	if err != nil {
		closeFn()
		return nil, nil, nil, err
	}
	host.Provide(engine.DomainsKey, engine.NewDomains(host, module.Default, domains))

	wanted, err := mgr.Wanted(ctx, module.ParseAppList(os.Getenv("KaizenGo_APPS")))
	if err != nil {
		closeFn()
		return nil, nil, nil, err
	}
	if err := module.Load(host, module.Default, wanted); err != nil {
		closeFn()
		return nil, nil, nil, err
	}
	return host, mgr, closeFn, nil
}
