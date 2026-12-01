package engine

import (
	"context"
	"fmt"
	"strings"
	"sync"

	sdkgql "kaizengo/internal/runtime/gql"
	"kaizengo/internal/host/module"
	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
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
	opMu          sync.RWMutex
	opTable       = map[string]*opEntry{}
	afterCommand  func(context.Context, CommandDone)
	specMountedFn func(*module.Host, appspec.AppSpec)
)

func opKey(app, name string) string { return app + "/" + name }

// RegisterOp records the in-process implementation for app.name.
// Query and command names are unique within an app.
func RegisterOp(app, kind, name, resource, action string, host *module.Host, fn OpFunc) {
	if app == "" || name == "" || fn == nil {
		return
	}
	opMu.Lock()
	defer opMu.Unlock()
	opTable[opKey(app, name)] = &opEntry{
		app: app, kind: kind, name: name,
		resource: resource, action: action, host: host, fn: fn,
	}
}

func clearAppOps(app string) {
	opMu.Lock()
	defer opMu.Unlock()
	prefix := app + "/"
	for k := range opTable {
		if strings.HasPrefix(k, prefix) {
			delete(opTable, k)
		}
	}
}

// OnCommand receives every successful command that was not itself a workflow step.
func OnCommand(fn func(context.Context, CommandDone)) {
	opMu.Lock()
	afterCommand = fn
	opMu.Unlock()
}

// OnSpecMounted receives an app spec after Setup and after a domain remount.
func OnSpecMounted(fn func(*module.Host, appspec.AppSpec)) {
	opMu.Lock()
	specMountedFn = fn
	opMu.Unlock()
}

func notifySpecMounted(host *module.Host, spec appspec.AppSpec) {
	opMu.RLock()
	fn := specMountedFn
	opMu.RUnlock()
	if fn != nil {
		fn(host, spec)
	}
}

// Invoke runs a registered operation named app.op.
// ACL is enforced unless call.System is set or no authorizer is registered.
func Invoke(ctx context.Context, ref string, call Call, args map[string]any) (any, error) {
	return invoke(ctx, ref, call, args, !call.System)
}

func invoke(ctx context.Context, ref string, call Call, args map[string]any, checkACL bool) (any, error) {
	app, name, err := splitRef(ref)
	if err != nil {
		return nil, err
	}
	opMu.RLock()
	op := opTable[opKey(app, name)]
	listener := afterCommand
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
	out, err := op.fn(ctx, call.OrgID, call.UserID, args)
	if err != nil {
		return nil, err
	}
	if op.kind == KindCommand && !call.FromWorkflow && listener != nil {
		cp := map[string]any{}
		for k, v := range args {
			cp[k] = v
		}
		listener(ctx, CommandDone{
			OrgID: call.OrgID, UserID: call.UserID,
			App: app, Name: name, Args: cp, Result: out,
		})
	}
	return out, nil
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
		return invoke(ctx, ref, Call{OrgID: orgID, UserID: userID}, args, false)
	}
}
