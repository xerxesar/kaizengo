package module

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/extension"
)

// Load sets up and mounts apps from the registry in dependency order.
func Load(host *Host, reg *Registry, wanted []string) error {
	if reg == nil {
		reg = Default
	}
	apps, err := reg.Resolve(wanted)
	if err != nil {
		return err
	}

	names := make([]string, 0, len(apps))
	for _, a := range apps {
		names = append(names, a.Manifest().Name)
	}
	if err := appspec.ValidateLoadedCapabilities(names); err != nil {
		return err
	}

	extension.ResetLoadState()

	// Register component exports and view slots before wiring yaml extends.
	for _, name := range names {
		spec, err := appspec.LoadApp(name)
		if err != nil {
			continue
		}
		extension.ApplyExports(spec)
	}
	for _, name := range names {
		spec, err := appspec.LoadApp(name)
		if err != nil {
			continue
		}
		if err := extension.ApplyExtends(spec); err != nil {
			return err
		}
	}

	// Degraded boot: a broken app (e.g. identity not yet upgraded, so its
	// schema/seed SQL fails) is recorded in host.Failed and skipped, never
	// fatal — app management (and every other healthy app) must stay usable
	// so the broken app can be inspected and upgraded.
	host.Loaded = make([]Manifest, 0, len(apps))
	host.Failed = nil
	setup := make([]App, 0, len(apps))
	for _, a := range apps {
		mf := a.Manifest()
		host.Log.Info("setup app", "name", mf.Name, "version", mf.Version)
		if err := a.Setup(host); err != nil {
			host.RecordFailure(mf.Name, fmt.Errorf("setup %s: %w", mf.Name, err))
			continue
		}
		host.ClearFailure(mf.Name)
		host.Loaded = append(host.Loaded, mf)
		setup = append(setup, a)
	}
	for _, fn := range host.startup {
		if err := fn(context.Background()); err != nil {
			host.RecordFailure("", fmt.Errorf("startup hook: %w", err))
		}
	}
	for _, a := range setup {
		mf := a.Manifest()
		host.Log.Info("mount app", "name", mf.Name)
		if err := a.Mount(host); err != nil {
			host.RecordFailure(mf.Name, fmt.Errorf("mount %s: %w", mf.Name, err))
			// Drop it from Loaded: its routes/GraphQL were not mounted.
			for i, m := range host.Loaded {
				if m.Name == mf.Name {
					host.Loaded = append(host.Loaded[:i], host.Loaded[i+1:]...)
					break
				}
			}
		}
	}
	return nil
}

// ParseAppList splits KaizenGo_APPS / CLI list: "core,status".
func ParseAppList(s string) []string {
	s = strings.TrimSpace(s)
	if s == "" || s == "*" {
		return nil
	}
	parts := strings.Split(s, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// AppsHandler lists loaded apps.
func AppsHandler(host *Host) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		for _, m := range host.Loaded {
			deps := strings.Join(m.Depends, ", ")
			if deps == "" {
				deps = "-"
			}
			fmt.Fprintf(w, "%s %s  depends=[%s]  %s\n", m.Name, m.Version, deps, m.Summary)
		}
		for _, f := range host.Failed {
			fmt.Fprintf(w, "%s FAILED  %s\n", f.Name, f.Err)
		}
	}
}

// NavHandler returns the core SPA apps menu catalog.
func NavHandler(host *Host) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(host.NavEntries())
	}
}
