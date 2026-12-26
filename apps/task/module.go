package task

import (
	"context"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appVersion = "0.1.0"

func init() {
	engine.RegisterModelHooks("task", "task_request", engine.Hooks{
		BeforeUpdate: beforeTaskRequestUpdate,
		AfterUpdate:  afterTaskRequestUpdate,
	})
	engine.OnLifecycleTransition(guardLifecycleTransition)
	module.Register(engine.New(engine.Options{
		AppName:    "task",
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

func skipDecisionHooks(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	v, _ := ctx.Value(skipTaskHooksKey{}).(bool)
	return v
}

func beforeTaskRequestUpdate(hc engine.HookContext) error {
	if skipDecisionHooks(hc.Context) {
		return nil
	}
	status := normalizeDecision(fmt.Sprint(hc.Fields["status"]))
	if status == "" {
		return nil
	}
	current := strings.TrimSpace(fmt.Sprint(hc.Record["status"]))
	if current != "" && current != "pending" {
		return fmt.Errorf("task request is already %s", current)
	}
	hc.Fields["decidedBy"] = hc.UserID
	hc.Fields["decidedAt"] = time.Now().UTC().Format(time.RFC3339)
	return nil
}

func afterTaskRequestUpdate(hc engine.HookContext) error {
	if skipDecisionHooks(hc.Context) {
		return nil
	}
	status := normalizeDecision(fmt.Sprint(hc.Fields["status"]))
	if status == "" {
		return nil
	}
	raw, ok := hc.Host.Lookup(ServiceName)
	if !ok {
		return nil
	}
	rt, ok := raw.(*Runtime)
	if !ok || rt == nil {
		return nil
	}
	ctx := hc.Context
	if ctx == nil {
		ctx = context.Background()
	}
	if err := rt.AfterDecision(ctx, hc.OrgID, engine.Record(hc.Record)); err != nil && hc.Host != nil && hc.Host.Log != nil {
		hc.Host.Log.Warn("task decision", "request", hc.RecordID, "err", err)
	}
	return nil
}
