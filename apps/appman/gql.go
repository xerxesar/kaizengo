package appman

import (
	"encoding/json"
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/i18n"
	"kaizengo/internal/runtime/engine"

	"github.com/graphql-go/graphql"
)

const resource = "appman"

func registerAppModel(host *module.Host, spec appspec.AppSpec, mgr *engine.Manager) error {
	acl.Register(acl.ResourceDescriptor{
		App:         "appman",
		Kind:        acl.KindApp,
		Name:        "appman",
		Resource:    resource,
		Label:       "App Manager",
		Description: "Install and upgrade platform apps",
		Actions:     acl.AppActions(),
		Surface:     "graphql",
	})
	acl.RegisterOperation(resource, acl.ActRead, "graphql", "appmanApps")
	acl.RegisterOperation(resource, acl.ActCreate, "graphql", "appmanInstallApp")
	acl.RegisterOperation(resource, acl.ActExecute, "graphql", "appmanInstallApp")
	acl.RegisterOperation(resource, acl.ActUpdate, "graphql", "appmanUpgradeApp")
	acl.RegisterOperation(resource, acl.ActExecute, "graphql", "appmanUpgradeApp")

	return engine.RegisterModel(host, spec, engine.RegisteredModel{
		Name:       "app",
		Resource:   resource,
		ObjectType: appRecordType(),
		List: func(ctx engine.RequestContext) ([]any, error) {
			apps, err := mgr.Apps(ctx.Context)
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(apps))
			for _, a := range apps {
				out = append(out, appToRecord(a))
			}
			return out, nil
		},
	})
}

func registerCommands(app *engine.App) {
	app.Command("installApp", func(c engine.HandlerCtx, args map[string]any) (any, error) {
		mgr, err := engine.ManagerFromHost(c.Host)
		if err != nil {
			return nil, err
		}
		name, _ := args["name"].(string)
		if strings.TrimSpace(name) == "" {
			return nil, fmt.Errorf("name is required")
		}
		info, err := mgr.Install(c.Context, name)
		if err != nil {
			return nil, err
		}
		if info == nil {
			return nil, fmt.Errorf("install returned no app")
		}
		return appToRecord(*info), nil
	})
	app.Command("upgradeApp", func(c engine.HandlerCtx, args map[string]any) (any, error) {
		mgr, err := engine.ManagerFromHost(c.Host)
		if err != nil {
			return nil, err
		}
		name, _ := args["name"].(string)
		if strings.TrimSpace(name) == "" {
			return nil, fmt.Errorf("name is required")
		}
		resolutions, err := parseResolutions(stringArg(args["resolutions"]))
		if err != nil {
			return nil, err
		}
		info, err := mgr.UpgradeWith(c.Context, name, engine.UpgradeOptions{
			Force:       boolArg(args["force"]),
			AcceptDrift: boolArg(args["acceptDrift"]),
			Resolutions: resolutions,
		})
		if err != nil {
			return nil, err
		}
		if info == nil {
			return nil, fmt.Errorf("upgrade returned no app")
		}
		return appToRecord(*info), nil
	})
}

func stringArg(v any) string {
	s, _ := v.(string)
	return s
}

func boolArg(v any) bool {
	b, _ := v.(bool)
	return b
}

// parseResolutions reads a JSON list of {path, side} objects.
// side is ours|tip or theirs|code.
func parseResolutions(raw string) (map[string]string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	var list []struct {
		Path string `json:"path"`
		Side string `json:"side"`
	}
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		return nil, fmt.Errorf("resolutions: %w", err)
	}
	out := make(map[string]string, len(list))
	for _, item := range list {
		path := strings.TrimSpace(item.Path)
		if path == "" {
			return nil, fmt.Errorf("resolution path is required")
		}
		switch strings.ToLower(strings.TrimSpace(item.Side)) {
		case "ours", "tip":
			out[path] = "ours"
		case "theirs", "code":
			out[path] = "theirs"
		default:
			return nil, fmt.Errorf("resolution %q: side must be ours or theirs", path)
		}
	}
	return out, nil
}

func appToRecord(a engine.AppInfo) engine.Record {
	deps := a.Depends
	if deps == nil {
		deps = []string{}
	}
	return engine.Record{
		"id":                 a.Name,
		"name":               a.Name,
		"title":              localizedAppText(a.Name, "title", a.Title),
		"summary":            localizedAppText(a.Name, "subtitle", a.Summary),
		"icon":               a.Icon,
		"color":              a.Color,
		"categories":         strings.Join(a.Categories, ", "),
		"version":            a.Version,
		"installedVersion":   a.InstalledVersion,
		"installed":          a.Installed,
		"loaded":             a.Loaded,
		"autoInstall":        a.AutoInstall,
		"upgrade":            a.Upgrade,
		"status":             a.Lane(),
		"depends":            strings.Join(deps, ", "),
		"conflictCount":      a.ConflictCount,
		"pendingMigrations":  a.PendingMigrations,
		"rebaseStatus":       a.RebaseStatus,
		"migratePending":     a.MigratePending,
		"conflicts":          conflictsJSON(a.Conflicts),
		"migrationConflicts": conflictsListJSON(a.MigrationConflicts),
		"loadError":          a.LoadError,
	}
}

// localizedAppText looks up "<app>.<suffix>" in the active locale and keeps
// the manifest text when no catalog entry exists.
func localizedAppText(app, suffix, fallback string) string {
	key := app + "." + suffix
	if translated := i18n.T(key); translated != key && strings.TrimSpace(translated) != "" {
		return translated
	}
	return fallback
}

func conflictsJSON(cs []appspec.Conflict) string {
	if len(cs) == 0 {
		return "[]"
	}
	b, err := json.Marshal(cs)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func conflictsListJSON(items []string) string {
	if len(items) == 0 {
		return "[]"
	}
	b, err := json.Marshal(items)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func appRecordType() *graphql.Object {
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "AppmanAppRecord",
		Fields: graphql.Fields{
			"id":                 mapStringID("id"),
			"name":               mapNonNullString("name"),
			"title":              mapNonNullString("title"),
			"summary":            mapNonNullString("summary"),
			"icon":               mapString("icon"),
			"color":              mapString("color"),
			"categories":         mapString("categories"),
			"version":            mapNonNullString("version"),
			"installedVersion":   mapString("installedVersion"),
			"installed":          mapNonNullBool("installed"),
			"loaded":             mapNonNullBool("loaded"),
			"autoInstall":        mapNonNullBool("autoInstall"),
			"upgrade":            mapNonNullBool("upgrade"),
			"status":             mapNonNullString("status"),
			"depends":            mapNonNullString("depends"),
			"conflictCount":      mapNonNullInt("conflictCount"),
			"pendingMigrations":  mapNonNullInt("pendingMigrations"),
			"rebaseStatus":       mapNonNullString("rebaseStatus"),
			"migratePending":     mapNonNullBool("migratePending"),
			"conflicts":          mapNonNullString("conflicts"),
			"migrationConflicts": mapNonNullString("migrationConflicts"),
			"loadError":          mapNonNullString("loadError"),
		},
	})
}

func sourceRecord(p graphql.ResolveParams) engine.Record {
	switch v := p.Source.(type) {
	case engine.Record:
		return v
	case map[string]any:
		return engine.Record(v)
	default:
		return engine.Record{}
	}
}

func mapStringID(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.ID),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return fmt.Sprint(sourceRecord(p)[key]), nil
		},
	}
}

func mapNonNullString(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return fmt.Sprint(sourceRecord(p)[key]), nil
		},
	}
}

func mapString(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			v := sourceRecord(p)[key]
			if v == nil || fmt.Sprint(v) == "" {
				return nil, nil
			}
			return fmt.Sprint(v), nil
		},
	}
}

func mapNonNullInt(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.Int),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			switch n := sourceRecord(p)[key].(type) {
			case int:
				return n, nil
			case int64:
				return int(n), nil
			case float64:
				return int(n), nil
			default:
				return 0, nil
			}
		},
	}
}

func mapNonNullBool(key string) *graphql.Field {
	return &graphql.Field{
		Type: graphql.NewNonNull(graphql.Boolean),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			v := sourceRecord(p)[key]
			switch t := v.(type) {
			case bool:
				return t, nil
			default:
				return false, nil
			}
		},
	}
}
