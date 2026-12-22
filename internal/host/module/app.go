package module

import (
	"context"
	"log/slog"
	"sync"

	"github.com/go-chi/chi/v5"
)

// LoadFailure records an app whose Setup/Mount failed at boot. Such apps are
// skipped (not in Loaded) but must not take the whole platform — and in
// particular app management — down with them.
type LoadFailure struct {
	Name string
	Err  string
}

// Host is the shared runtime bag for loaded apps (DB, clients, router, …).
type Host struct {
	Router *chi.Mux
	Log    *slog.Logger
	Loaded []Manifest
	Failed []LoadFailure

	servicesMu sync.RWMutex
	services   map[string]any
	nav        []NavEntry
	GQL        *GraphQLRegistry
	startup    []func(context.Context) error
	shutdown   []func(context.Context) error
}

func NewHost(router *chi.Mux, log *slog.Logger) *Host {
	if log == nil {
		log = slog.Default()
	}
	return &Host{
		Router:   router,
		Log:      log,
		services: make(map[string]any),
		GQL:      newGraphQLRegistry(),
	}
}

// RecordFailure notes a failed app setup/mount, replacing any prior entry.
func (h *Host) RecordFailure(name string, err error) {
	if err == nil {
		return
	}
	for i, f := range h.Failed {
		if f.Name == name {
			h.Failed[i].Err = err.Error()
			return
		}
	}
	h.Failed = append(h.Failed, LoadFailure{Name: name, Err: err.Error()})
	if h.Log != nil {
		h.Log.Error("app setup failed; continuing without it", "name", name, "err", err)
	}
}

// ClearFailure drops a failure record (e.g. after a successful retry).
func (h *Host) ClearFailure(name string) {
	for i, f := range h.Failed {
		if f.Name == name {
			h.Failed = append(h.Failed[:i], h.Failed[i+1:]...)
			return
		}
	}
}

// Failure returns the recorded load error for name, if any.
func (h *Host) Failure(name string) (string, bool) {
	for _, f := range h.Failed {
		if f.Name == name {
			return f.Err, true
		}
	}
	return "", false
}

// OnStart registers a lifecycle hook run after all app Setup phases.
func (h *Host) OnStart(fn func(context.Context) error) {
	h.startup = append(h.startup, fn)
}

// OnStop registers a lifecycle hook for graceful shutdown.
func (h *Host) OnStop(fn func(context.Context) error) {
	h.shutdown = append(h.shutdown, fn)
}

// Provide registers a named service for other apps.
func (h *Host) Provide(name string, svc any) {
	h.servicesMu.Lock()
	defer h.servicesMu.Unlock()
	h.services[name] = svc
}

// Unprovide removes a named service (dynamic apps on delete).
func (h *Host) Unprovide(name string) {
	h.servicesMu.Lock()
	defer h.servicesMu.Unlock()
	delete(h.services, name)
}

// Lookup returns a service registered with Provide.
func (h *Host) Lookup(name string) (any, bool) {
	h.servicesMu.RLock()
	defer h.servicesMu.RUnlock()
	svc, ok := h.services[name]
	return svc, ok
}
