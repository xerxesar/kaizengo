package engine

import (
	"context"
	"sync"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/i18n"
)

// HookContext is passed to lifecycle hooks. Fields is mutable on Before* hooks.
type HookContext struct {
	Context  context.Context
	App      appspec.AppSpec
	Model    appspec.ModelSpec
	OrgID    string
	UserID   string
	RecordID string
	Fields   map[string]any
	Record   Record
	Models   *ModelRegistry
	Host     *module.Host
}

type hookRuntime struct {
	models *ModelRegistry
	host   *module.Host
}

type hookRuntimeKey struct{}

func withHookRuntime(ctx context.Context, models *ModelRegistry, host *module.Host) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithValue(ctx, hookRuntimeKey{}, hookRuntime{models: models, host: host})
}

func hookRuntimeFrom(ctx context.Context) (models *ModelRegistry, host *module.Host) {
	if ctx == nil {
		return nil, nil
	}
	rt, _ := ctx.Value(hookRuntimeKey{}).(hookRuntime)
	return rt.models, rt.host
}

// T translates a catalog key (same catalogs as the SPA `t()` helper).
func (hc HookContext) T(key string) string {
	return i18n.T(key)
}

// Tf is T with fmt.Sprintf-style formatting.
func (hc HookContext) Tf(key string, args ...any) string {
	return i18n.Tf(key, args...)
}

// ListFilterFunc filters list/count/group results for the current caller.
// It runs after model ACL masking and before search/domain filtering, sorting
// and pagination. Trusted in-process calls (engine.WithInternal) skip it.
type ListFilterFunc func(ctx context.Context, host *module.Host, records []Record) ([]Record, error)

// Hooks are optional Go callbacks for custom controller logic.
// Compute fills fields whose spec says `compute: hook`, keyed by field name.
type Hooks struct {
	BeforeCreate func(HookContext) error
	AfterCreate  func(HookContext) error
	BeforeUpdate func(HookContext) error
	AfterUpdate  func(HookContext) error
	BeforeDelete func(HookContext) error
	AfterDelete  func(HookContext) error
	Compute      map[string]func(HookContext) (any, error)
	ListFilter   ListFilterFunc
}

// HookRegistry maps model name → hooks.
type HookRegistry struct {
	byModel map[string]Hooks
}

func NewHookRegistry() *HookRegistry {
	return &HookRegistry{byModel: make(map[string]Hooks)}
}

func (r *HookRegistry) Register(model string, h Hooks) {
	if r == nil {
		return
	}
	if r.byModel == nil {
		r.byModel = make(map[string]Hooks)
	}
	r.byModel[model] = h
}

func (r *HookRegistry) forModel(model string) Hooks {
	if r == nil {
		return Hooks{}
	}
	return r.byModel[model]
}

var (
	globalModelHooksMu sync.Mutex
	globalModelHooks   = map[string]map[string]Hooks{}
)

// RegisterModelHooks records lifecycle callbacks for a model in an app.
// Call from a model package init() so engine.New picks them up.
func RegisterModelHooks(app, model string, h Hooks) {
	if app == "" || model == "" {
		return
	}
	globalModelHooksMu.Lock()
	defer globalModelHooksMu.Unlock()
	byModel, ok := globalModelHooks[app]
	if !ok {
		byModel = map[string]Hooks{}
		globalModelHooks[app] = byModel
	}
	byModel[model] = h
}

func applyRegisteredHooks(a *App) {
	if a == nil || a.opts.AppName == "" {
		return
	}
	globalModelHooksMu.Lock()
	defer globalModelHooksMu.Unlock()
	for model, h := range globalModelHooks[a.opts.AppName] {
		a.Hooks(model, h)
	}
}

// Hooks registers lifecycle callbacks for a model. Returns a for chaining.
func (a *App) Hooks(model string, h Hooks) *App {
	if a.opts.Hooks == nil {
		a.opts.Hooks = NewHookRegistry()
	}
	a.opts.Hooks.Register(model, h)
	return a
}
