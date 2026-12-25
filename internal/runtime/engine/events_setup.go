package engine

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/history"
	"kaizengo/internal/platform/postgres"
	"kaizengo/internal/platform/search"
	"kaizengo/internal/runtime/install"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ModelRegistry exposes CRUD for models declared in app.yaml. Its services are
// swapped in place when the app's domain is remounted, so holders of the
// registry always see the current models.
type ModelRegistry struct {
	mu     sync.RWMutex
	byName map[string]*modelService
}

func (r *ModelRegistry) swap(byName map[string]*modelService) map[string]*modelService {
	r.mu.Lock()
	defer r.mu.Unlock()
	prev := r.byName
	r.byName = byName
	return prev
}

func (r *ModelRegistry) Create(ctx context.Context, orgID, authorID, model string, fields map[string]any) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.Create(ctx, orgID, authorID, fields)
}

func (r *ModelRegistry) Update(ctx context.Context, orgID, model, id string, fields map[string]any) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.Update(ctx, orgID, id, fields)
}

func (r *ModelRegistry) Delete(ctx context.Context, orgID, model, id string) error {
	svc, err := r.require(model)
	if err != nil {
		return err
	}
	return svc.Delete(ctx, orgID, id)
}

func (r *ModelRegistry) List(ctx context.Context, orgID, model string) ([]Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.List(ctx, orgID)
}

func (r *ModelRegistry) ListPage(ctx context.Context, orgID, model string, opts ListPageOpts) (ListPageResult, error) {
	svc, err := r.require(model)
	if err != nil {
		return ListPageResult{}, err
	}
	return svc.ListPage(ctx, orgID, opts)
}

func (r *ModelRegistry) Count(ctx context.Context, orgID, model string) (int, error) {
	return r.CountOpts(ctx, orgID, model, ListPageOpts{})
}

func (r *ModelRegistry) CountOpts(ctx context.Context, orgID, model string, opts ListPageOpts) (int, error) {
	svc, err := r.require(model)
	if err != nil {
		return 0, err
	}
	return svc.CountOpts(ctx, orgID, opts)
}

func (r *ModelRegistry) Groups(ctx context.Context, orgID, model string, opts ListPageOpts) ([]GroupBucket, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.Groups(ctx, orgID, opts)
}

func (r *ModelRegistry) Get(ctx context.Context, orgID, model, id string) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.Get(ctx, orgID, id)
}

// GetByID loads a record by primary key without an org scope (for cross-lookups).
func (r *ModelRegistry) GetByID(ctx context.Context, model, id string) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	rec, err := svc.getRaw(ctx, id)
	if err != nil {
		return nil, err
	}
	if boolVal(rec["deleted"]) {
		return nil, errNotFound
	}
	return rec, nil
}

// FindBy returns the first non-deleted row matching field=value (not org-scoped).
func (r *ModelRegistry) FindBy(ctx context.Context, model, field, value string) (Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.findBy(ctx, field, value)
}

// ListBy returns non-deleted rows for an org where field=value.
func (r *ModelRegistry) ListBy(ctx context.Context, orgID, model, field, value string) ([]Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.listBy(ctx, orgID, field, value)
}

// ListAll returns every non-deleted row for a model (not org-scoped).
func (r *ModelRegistry) ListAll(ctx context.Context, model string) ([]Record, error) {
	svc, err := r.require(model)
	if err != nil {
		return nil, err
	}
	return svc.listAll(ctx)
}

func (r *ModelRegistry) require(model string) (*modelService, error) {
	if r == nil {
		return nil, fmt.Errorf("model registry not initialized")
	}
	r.mu.RLock()
	svc, ok := r.byName[model]
	r.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("unknown model %q", model)
	}
	return svc, nil
}

// EventsSetup is the result of wiring Postgres schema migrations and models.
// Name kept for call-site compatibility; there is no event store.
type EventsSetup struct {
	Models  *ModelRegistry
	Schema  string
	AppName string
	Pool    *pgxpool.Pool
}

// SetupEvents uses the platform Postgres connector, applies apps/<app>/migrations,
// and registers model CRUD for the app schema.
func SetupEvents(host *module.Host, appName string, spec appspec.AppSpec, hooks *HookRegistry) (*EventsSetup, error) {
	return setupEvents(host, appName, spec, hooks, nil, nil)
}

// setupEvents builds model services for spec. ddl lists the tables and columns
// to create (additive). With reg set, the services of an already set-up app are
// replaced in place and migrations are not re-run.
func setupEvents(host *module.Host, appName string, spec appspec.AppSpec, hooks *HookRegistry, ddl []tableDDL, reg *ModelRegistry) (*EventsSetup, error) {
	db, err := postgres.FromHost(host)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", appName, err)
	}
	schema := app.Env(schemaEnv(appName), spec.Schema)
	ctx := context.Background()
	spec.Schema = schema

	if reg == nil {
		store, err := app.SchemaStoreFromHost(ctx, host, schema)
		if err != nil {
			return nil, fmt.Errorf("%s postgres schema %q: %w", appName, schema, err)
		}
		if err := app.ApplyMigrationsFromDir(ctx, store, appName, schema); err != nil {
			return nil, err
		}
	}
	if err := ensureSchema(ctx, db.Pool(), schema, spec, ddl); err != nil {
		return nil, fmt.Errorf("%s schema: %w", appName, err)
	}
	if err := history.EnsureBootstrap(ctx, db.Pool()); err != nil {
		return nil, fmt.Errorf("%s history: %w", appName, err)
	}

	if reg == nil {
		reg = &ModelRegistry{}
	}
	services := map[string]*modelService{}
	for _, model := range spec.Models {
		if model.Virtual {
			continue
		}
		svc := newModelService(db.Pool(), spec, model, hooks)
		svc.registry = reg
		svc.host = host
		services[model.Name] = svc
		if !spec.HasCQRS() {
			registerModelGQL(host, spec, svc)
		}
		search.RegisterReindexer(spec.Name, model.Name, svc.reindexAll)
	}
	reg.swap(services)

	return &EventsSetup{Models: reg, Schema: schema, AppName: appName, Pool: db.Pool()}, nil
}

func schemaEnv(appName string) string {
	return "KaizenGo_" + strings.ToUpper(appName) + "_SCHEMA"
}

// ModelsKey is the host bag key for an app's ModelRegistry.
func ModelsKey(appName string) string {
	return appName + ".models"
}

// AppKey is the host bag key for an engine *App. Unlike the bare app name it is
// never shadowed by a service the app provides under its own name (permissions).
func AppKey(appName string) string {
	return "engine.app." + appName
}

// AppFromHost returns the engine app named appName, if it is loaded.
func AppFromHost(host *module.Host, appName string) (*App, bool) {
	if host == nil {
		return nil, false
	}
	raw, ok := host.Lookup(AppKey(appName))
	if !ok {
		return nil, false
	}
	a, ok := raw.(*App)
	return a, ok && a != nil
}

// ModelsFromHost returns the ModelRegistry provided during another app's Setup.
func ModelsFromHost(host *module.Host, appName string) (*ModelRegistry, error) {
	if host == nil {
		return nil, fmt.Errorf("host is nil")
	}
	raw, ok := host.Lookup(ModelsKey(appName))
	if !ok {
		return nil, fmt.Errorf("%s models not registered", appName)
	}
	reg, ok := raw.(*ModelRegistry)
	if !ok || reg == nil {
		return nil, fmt.Errorf("%s models have unexpected type %T", appName, raw)
	}
	return reg, nil
}
