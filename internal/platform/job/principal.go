package job

import (
	"context"
	"fmt"
	"strings"

	"kaizengo/internal/runtime/engine"
)

func (rt *Runtime) principal(ctx context.Context, orgID string, action Action, caller string) (string, error) {
	if action.Kind == "notify" || (action.FromStep && strings.TrimSpace(action.Kind) == "") {
		return caller, nil
	}
	if strings.TrimSpace(action.As) == "" {
		if strings.TrimSpace(caller) != "" {
			return caller, nil
		}
		return "", fmt.Errorf("job %s: no user", action.Name)
	}
	users, err := rt.usersForAudience(ctx, orgID, action.As)
	if err != nil {
		return "", err
	}
	if len(users) == 0 {
		return "", fmt.Errorf("job %s: no user for %s", action.Name, action.As)
	}
	return users[0], nil
}

func (rt *Runtime) usersForAudience(ctx context.Context, orgID, audience string) ([]string, error) {
	audience = strings.TrimSpace(audience)
	switch {
	case strings.HasPrefix(audience, "user:"):
		id := strings.TrimSpace(strings.TrimPrefix(audience, "user:"))
		if id == "" {
			return nil, nil
		}
		return []string{id}, nil
	case strings.HasPrefix(audience, "role:"):
		return rt.usersInRole(ctx, orgID, strings.TrimPrefix(audience, "role:"))
	default:
		return nil, nil
	}
}

func (rt *Runtime) usersInRole(ctx context.Context, orgID, roleName string) ([]string, error) {
	roleName = strings.TrimSpace(roleName)
	if rt.usersFor != nil {
		return rt.usersFor(ctx, orgID, roleName)
	}
	if rt.host == nil || roleName == "" {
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

func (rt *Runtime) orgIDs(ctx context.Context) ([]string, error) {
	if rt.orgsFor != nil {
		return rt.orgsFor(ctx)
	}
	if rt.host == nil {
		return nil, nil
	}
	raw, ok := rt.host.Lookup(engine.ModelsKey("identity"))
	if !ok {
		return nil, nil
	}
	reg, ok := raw.(*engine.ModelRegistry)
	if !ok || reg == nil {
		return nil, nil
	}
	rows, err := reg.ListAll(engine.WithInternal(ctx), "organization")
	if err != nil {
		return nil, err
	}
	var ids []string
	for _, row := range rows {
		if deleted, _ := row["deleted"].(bool); deleted {
			continue
		}
		id := strings.TrimSpace(fmt.Sprint(row["id"]))
		if id == "" || id == "<nil>" {
			continue
		}
		ids = append(ids, id)
	}
	return ids, nil
}
