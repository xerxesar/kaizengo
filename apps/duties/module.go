package duties

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appVersion = "0.1.0"

func init() {
	engine.RegisterCommandHandler("duties", "decideDuty", handleDecideDuty)
	engine.OnLifecycleTransition(guardLifecycleTransition)
	module.Register(engine.New(engine.Options{
		AppName:    "duties",
		Version:    appVersion,
		AutoSchema: true,
		Setup:      setup,
	}))
}

func setup(host *module.Host, _ *engine.EventsSetup) error {
	rt := NewFromHost(host)
	host.Provide(ServiceName, rt)
	rt.Start()
	host.OnStop(func(context.Context) error {
		rt.Stop()
		return nil
	})
	return nil
}

// handleDecideDuty is the single decision path: it updates the request and
// runs triggers/workflow resume synchronously, so side-effect failures
// surface to the caller instead of being swallowed after commit.
func handleDecideDuty(ctx engine.HandlerCtx, args map[string]any) (any, error) {
	rt, err := FromHost(ctx.Host)
	if err != nil {
		return nil, err
	}
	id := strings.TrimSpace(fmt.Sprint(args["id"]))
	if id == "" || id == "<nil>" {
		return nil, fmt.Errorf("id is required")
	}
	status := strings.TrimSpace(fmt.Sprint(args["status"]))
	comment := strings.TrimSpace(fmt.Sprint(args["comment"]))
	if comment == "<nil>" {
		comment = ""
	}
	return rt.Decide(ctx.Context, ctx.OrgID, ctx.UserID, id, status, comment)
}

func guardLifecycleTransition(ev engine.LifecycleTransition) error {
	if ev.Host == nil {
		return nil
	}
	raw, ok := ev.Host.Lookup(ServiceName)
	if !ok {
		return nil
	}
	rt, ok := raw.(*Runtime)
	if !ok || rt == nil {
		return nil
	}
	ctx := ev.Context
	if ctx == nil {
		ctx = context.Background()
	}
	return rt.CheckTransition(ctx, ev)
}
