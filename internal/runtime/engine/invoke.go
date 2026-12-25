package engine

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"
)

// OpFunc runs one query or command the way its GraphQL resolver does, without
// the HTTP layer. orgID and userID are the caller the workflow run is acting as.
type OpFunc func(ctx context.Context, orgID, userID string, args map[string]any) (any, error)

// Call is who is invoking an operation.
type Call struct {
	OrgID, UserID string
	// System skips the ACL check. Workflow steps leave this false so the
	// originating user is checked.
	System bool
	// FromWorkflow stops a step's command from starting another run.
	FromWorkflow bool
}

// CommandDone is a command that finished successfully.
type CommandDone struct {
	Host          *module.Host
	OrgID, UserID string
	App, Name     string
	Args          map[string]any
	Result        any
}

type opEntry struct {
	app, kind, name string
	resource        string
	action          string
	host            *module.Host
	fn              OpFunc
}

var (
	opMu         sync.RWMutex
	opTable      = map[string]*opEntry{}
	gqlOpAliases = map[string]*opEntry{}
	commandHooks []func(context.Context, CommandDone)
	specHooks    []func(*module.Host, appspec.AppSpec)
)

// opKey scopes an operation to one platform. Several databases can be loaded
// in this process; app.name alone would let the last Setup replace every other
// database's queries and commands.
func opKey(host *module.Host, app, name string) string {
	return fmt.Sprintf("%p\x00%s\x00%s", host, app, name)
}

// RegisterOp records the in-process implementation for app.name on one host.
// Query and command names are unique within an app on that host.
func RegisterOp(app, kind, name, resource, action string, host *module.Host, fn OpFunc) {
	if app == "" || name == "" || fn == nil {
		return
	}
	opMu.Lock()
	defer opMu.Unlock()
	opTable[opKey(host, app, name)] = &opEntry{
		app: app, kind: kind, name: name,
		resource: resource, action: action, host: host, fn: fn,
	}
}

func gqlAliasKey(host *module.Host, field string) string {
	return fmt.Sprintf("%p\x00%s", host, strings.TrimSpace(field))
}

// RegisterGqlCommandAlias maps a GraphQL root command field to its registered
// in-process op (e.g. minesCreateLog → mines.createLog).
func RegisterGqlCommandAlias(host *module.Host, app, field, name string) {
	if app == "" || field == "" || name == "" {
		return
	}
	opMu.Lock()
	defer opMu.Unlock()
	if op := opTable[opKey(host, app, name)]; op != nil {
		gqlOpAliases[gqlAliasKey(host, field)] = op
	}
}

func clearAppOps(host *module.Host, app string) {
	opMu.Lock()
	defer opMu.Unlock()
	prefix := fmt.Sprintf("%p\x00%s\x00", host, app)
	for k := range opTable {
		if strings.HasPrefix(k, prefix) {
			delete(opTable, k)
		}
	}
	for k, op := range gqlOpAliases {
		if op.host == host && op.app == app {
			delete(gqlOpAliases, k)
		}
	}
}

// OnCommand receives every successful command that was not itself a workflow step.
// Each database platform registers its own hook; events carry the host they ran on.
func OnCommand(fn func(context.Context, CommandDone)) {
	if fn == nil {
		return
	}
	opMu.Lock()
	commandHooks = append(commandHooks, fn)
	opMu.Unlock()
}

// OnSpecMounted receives an app spec after Setup and after a domain remount.
// Each database platform registers its own hook and ignores other hosts.
func OnSpecMounted(fn func(*module.Host, appspec.AppSpec)) {
	if fn == nil {
		return
	}
	opMu.Lock()
	specHooks = append(specHooks, fn)
	opMu.Unlock()
}

func notifySpecMounted(host *module.Host, spec appspec.AppSpec) {
	opMu.RLock()
	hooks := append([]func(*module.Host, appspec.AppSpec){}, specHooks...)
	opMu.RUnlock()
	for _, fn := range hooks {
		fn(host, spec)
	}
}

// Invoke runs a registered operation named app.op on host.
// ACL is enforced unless call.System is set or no authorizer is registered.
func Invoke(ctx context.Context, host *module.Host, ref string, call Call, args map[string]any) (any, error) {
	return invoke(ctx, host, ref, call, args, !call.System)
}

func invoke(ctx context.Context, host *module.Host, ref string, call Call, args map[string]any, checkACL bool) (any, error) {
	app, name, err := splitRef(ref)
	if err != nil {
		return nil, err
	}
	opMu.RLock()
	op := opTable[opKey(host, app, name)]
	opMu.RUnlock()
	if op == nil {
		return nil, fmt.Errorf("operation %s is not registered", ref)
	}
	if checkACL {
		if err := authorizeOp(ctx, op, call); err != nil {
			return nil, err
		}
	}
	if args == nil {
		args = map[string]any{}
	}
	out, err := op.fn(WithActor(ctx, call.UserID), call.OrgID, call.UserID, args)
	if err != nil {
		return nil, err
	}
	notifyOpDone(ctx, host, app, op, call, args, out)
	return out, nil
}

func notifyOpDone(
	ctx context.Context,
	host *module.Host,
	app string,
	op *opEntry,
	call Call,
	args map[string]any,
	out any,
) {
	opMu.RLock()
	hooks := append([]func(context.Context, CommandDone){}, commandHooks...)
	opMu.RUnlock()
	if op.kind != KindCommand || call.FromWorkflow || len(hooks) == 0 {
		return
	}
	cp := map[string]any{}
	for k, v := range args {
		cp[k] = v
	}
	ev := CommandDone{
		Host: host, OrgID: call.OrgID, UserID: call.UserID,
		App: app, Name: op.name, Args: cp, Result: out,
	}
	for _, hook := range hooks {
		hook(ctx, ev)
	}
}

func authorizeOp(ctx context.Context, op *opEntry, call Call) error {
	if op.host == nil || op.resource == "" {
		return nil
	}
	authz, err := sdkgql.LookupAuthorizer(op.host, acl.ServiceName)
	if err != nil {
		return nil
	}
	return authz.MustAllow(ctx, acl.Check{
		OrgID: call.OrgID, Resource: op.resource, Action: op.action,
	})
}

func splitRef(ref string) (app, name string, err error) {
	ref = strings.TrimSpace(ref)
	app, name, ok := strings.Cut(ref, ".")
	if !ok || app == "" || name == "" || strings.Contains(name, ".") {
		return "", "", fmt.Errorf("operation %q must be app.name", ref)
	}
	return app, name, nil
}

func registerAndResolve(host *module.Host, app, kind, name, resource, action string, fn OpFunc) func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
	RegisterOp(app, kind, name, resource, action, host, fn)
	ref := app + "." + name
	return func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
		return invoke(ctx, host, ref, Call{OrgID: orgID, UserID: userID}, args, false)
	}
}
