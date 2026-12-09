package workflow

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/runtime/engine"
)

// usersFor, when set, replaces the permissions lookup. Tests use it.
// A nil func with a nil host leaves role audiences unresolved.

func (rt *Runtime) resolveAudience(ctx context.Context, orgID, audience string, env bindEnv) ([]string, error) {
	raw := strings.TrimSpace(audience)
	resolved := strings.TrimSpace(bindStringEnv(env, raw))
	switch {
	case resolved == "":
		return nil, nil
	case strings.HasPrefix(resolved, "user:"):
		id := strings.TrimSpace(strings.TrimPrefix(resolved, "user:"))
		if id == "" {
			return nil, nil
		}
		return []string{id}, nil
	case strings.HasPrefix(resolved, "role:"):
		name := strings.TrimSpace(strings.TrimPrefix(resolved, "role:"))
		if name == "" {
			return nil, nil
		}
		return rt.usersInRole(ctx, orgID, name)
	case strings.HasPrefix(raw, "$."):
		return []string{resolved}, nil
	default:
		return nil, nil
	}
}

func (rt *Runtime) usersInRole(ctx context.Context, orgID, roleName string) ([]string, error) {
	if rt.usersFor != nil {
		return rt.usersFor(ctx, orgID, roleName)
	}
	if rt.host == nil {
		return nil, nil
	}
	raw, ok := rt.host.Lookup(engine.ModelsKey("permissions"))
	if !ok {
		return nil, nil
	}
	reg, ok := raw.(*engine.ModelRegistry)
	if !ok || reg == nil {
		return nil, nil
	}
	ctx = engine.WithInternal(ctx)
	roles, err := reg.List(ctx, orgID, "role")
	if err != nil {
		return nil, err
	}
	var roleID string
	for _, role := range roles {
		if strings.EqualFold(fmt.Sprint(role["name"]), roleName) {
			roleID = fmt.Sprint(role["id"])
			break
		}
	}
	if roleID == "" || roleID == "<nil>" {
		return nil, nil
	}
	links, err := reg.List(ctx, orgID, "user_role")
	if err != nil {
		return nil, err
	}
	var users []string
	seen := map[string]struct{}{}
	for _, link := range links {
		if fmt.Sprint(link["roleId"]) != roleID {
			continue
		}
		uid := strings.TrimSpace(fmt.Sprint(link["userId"]))
		if uid == "" || uid == "<nil>" {
			continue
		}
		if _, ok := seen[uid]; ok {
			continue
		}
		seen[uid] = struct{}{}
		users = append(users, uid)
	}
	return users, nil
}

func (rt *Runtime) runForLinks(ctx context.Context, run Run) Run {
	if run.ID == "" || rt.store == nil {
		return run
	}
	if len(LinksForRun(run)) > 0 {
		return run
	}
	full, _, err := rt.store.GetRun(ctx, run.ID)
	if err != nil {
		return run
	}
	return full
}

func linksForNotify(run Run) []RecordLink {
	return LinksForRun(run)
}

func (rt *Runtime) deliver(ctx context.Context, run Run, stepKey, kind, status, audience, message string, sendMail bool) error {
	status = NoteStatusFor(kind, status)
	env := bindEnv{input: run.Input, context: run.Context, outputs: nil}
	users, err := rt.resolveAudience(ctx, run.OrgID, audience, env)
	if err != nil {
		return err
	}
	run = rt.runForLinks(ctx, run)
	links := linksForNotify(run)
	if len(users) == 0 {
		return rt.store.Notify(ctx, Notification{
			OrgID: run.OrgID, RunID: run.ID, StepKey: stepKey,
			Kind: kind, Status: status, Audience: audience, Message: message, Links: links,
		})
	}
	subject := message
	if kind == NoteFailure {
		subject = "Workflow failed"
	}
	for _, uid := range users {
		if err := rt.store.Notify(ctx, Notification{
			OrgID: run.OrgID, UserID: uid, RunID: run.ID, StepKey: stepKey,
			Kind: kind, Status: status, Audience: audience, Message: message, Links: links,
		}); err != nil {
			return err
		}
		if sendMail {
			if err := rt.store.SaveMail(ctx, Mail{
				OrgID: run.OrgID, UserID: uid, RunID: run.ID,
				Subject: subject, Body: message,
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

// allowed reports whether userID may ack this audience.
// An unresolved audience (no directory, or a role with nobody in it) is closed
// once a directory is configured. Tests without a directory stay open.
func (rt *Runtime) allowed(ctx context.Context, run Run, audience, userID string) (bool, error) {
	env := bindEnv{input: run.Input, context: run.Context, outputs: nil}
	users, err := rt.resolveAudience(ctx, run.OrgID, audience, env)
	if err != nil {
		return false, err
	}
	if len(users) == 0 {
		return rt.usersFor == nil && rt.host == nil, nil
	}
	for _, id := range users {
		if id == userID {
			return true, nil
		}
	}
	return false, nil
}
