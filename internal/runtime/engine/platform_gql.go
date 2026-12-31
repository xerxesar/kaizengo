package engine

import (
	"context"
	"fmt"
	"strings"
	"time"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"
	"kaizengo/internal/runtime/install"

	"github.com/graphql-go/graphql"
)

// DomainResource guards the domain API (admins hold it through the "*" seed).
const DomainResource = "platform.api.domain"

// RegisterPlatformAPI adds the domain and catalog fields that make every app's
// domain manageable over GraphQL (CLI, tools, external non-Go apps).
func RegisterPlatformAPI(host *module.Host, doms *Domains) {
	RegisterBatchAPI(host)
	RegisterHistoryAPI(host)
	acl.Register(acl.ResourceDescriptor{
		App: "platform", Kind: acl.KindAPI, Name: "domain", Resource: DomainResource,
		Label: "Domains", Description: "Read, apply, revert, back up, and restore app domain layers",
		Actions: acl.CRUDActions(), Surface: "graphql",
	})

	domainType := platformDomainType()
	revisionType := platformRevisionType()
	strList := graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))
	migrateHintType := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformDomainMigrateHint",
		Fields: graphql.Fields{
			"path": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"hint": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"stub": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
		},
	})
	resultType := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformDomainApplyResult",
		Fields: graphql.Fields{
			"domain":          &graphql.Field{Type: graphql.NewNonNull(domainType)},
			"changes":         &graphql.Field{Type: strList},
			"dryRun":          &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"migrateRequired": &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"migrateHints":    &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(migrateHintType)))},
			"proposedSpec":    &graphql.Field{Type: graphql.String},
		},
	})
	require := func(p graphql.ResolveParams, action string) error {
		_, err := sdkgql.RequireAction(host, acl.ServiceName, p, DomainResource, action)
		return err
	}
	appArg := func(p graphql.ResolveParams) string {
		name, _ := p.Args["app"].(string)
		return strings.TrimSpace(name)
	}
	writeAction := func(dryRun bool, action string) string {
		if dryRun {
			return acl.ActRead
		}
		return action
	}

	host.GQL.RegisterQuery("platformDomains", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(domainType))),
		Description: "Every app's domain; kind filters to \"compiled\" or \"dynamic\"",
		Args: graphql.FieldConfigArgument{
			"kind": &graphql.ArgumentConfig{Type: graphql.String},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			kind, _ := p.Args["kind"].(string)
			kind = strings.TrimSpace(kind)
			if kind != "" && kind != DomainDynamic && kind != DomainCompiled {
				return nil, fmt.Errorf("kind must be %q or %q", DomainCompiled, DomainDynamic)
			}
			list, err := doms.List(p.Context)
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(list))
			for _, d := range list {
				if kind == "" || d.Kind == kind {
					out = append(out, domainMap(d))
				}
			}
			return out, nil
		},
	})

	host.GQL.RegisterQuery("platformDomain", &graphql.Field{
		Type:        domainType,
		Description: "One app's domain: the effective document plus its stored layer",
		Args: graphql.FieldConfigArgument{
			"app": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			d, err := doms.Get(p.Context, appArg(p))
			if err != nil || d == nil {
				return nil, err
			}
			return domainMap(*d), nil
		},
	})

	host.GQL.RegisterQuery("platformDomainRevisions", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(revisionType))),
		Description: "Stored base and layer revisions of an app, newest first",
		Args: graphql.FieldConfigArgument{
			"app": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			recs, err := doms.History(p.Context, appArg(p))
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(recs))
			for _, r := range recs {
				out = append(out, revisionMap(r))
			}
			return out, nil
		},
	})

	host.GQL.RegisterQuery("platformDomainRevision", &graphql.Field{
		Type: revisionType,
		Args: graphql.FieldConfigArgument{
			"app":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"revision": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.Int)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			rev, _ := p.Args["revision"].(int)
			r, err := doms.Revision(p.Context, appArg(p), int64(rev))
			if err != nil || r == nil {
				return nil, err
			}
			return revisionMap(*r), nil
		},
	})

	host.GQL.RegisterQuery("platformDomainDiff", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewObject(graphql.ObjectConfig{
			Name: "PlatformDomainDiff",
			Fields: graphql.Fields{
				"app":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
				"changes":      &graphql.Field{Type: strList},
				"migrateHints": &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(migrateHintType)))},
			},
		})),
		Args: graphql.FieldConfigArgument{
			"spec": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			doc, _ := p.Args["spec"].(string)
			app, changes, hints, err := doms.DiffWithMigrate(p.Context, doc)
			if err != nil {
				return nil, err
			}
			hintMaps := make([]any, 0, len(hints))
			for _, h := range hints {
				hintMaps = append(hintMaps, map[string]any{"path": h.Path, "hint": h.Hint, "stub": h.Stub})
			}
			return map[string]any{"app": app, "changes": changes, "migrateHints": hintMaps}, nil
		},
	})

	host.GQL.RegisterQuery("platformDomainMigratePending", &graphql.Field{
		Type: graphql.NewObject(graphql.ObjectConfig{
			Name: "PlatformDomainMigratePending",
			Fields: graphql.Fields{
				"app":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
				"proposedSpec": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
				"migrateHints": &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(migrateHintType)))},
			},
		}),
		Description: "Stashed tip proposal that needs a data migration (from a prior apply/add-field that gated on migrate)",
		Args: graphql.FieldConfigArgument{
			"app": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			name := appArg(p)
			proposed, hints, ok := doms.PendingMigrate(name)
			if !ok || strings.TrimSpace(proposed) == "" {
				return nil, nil
			}
			hintMaps := make([]any, 0, len(hints))
			for _, h := range hints {
				hintMaps = append(hintMaps, map[string]any{"path": h.Path, "hint": h.Hint, "stub": h.Stub})
			}
			return map[string]any{"app": name, "proposedSpec": proposed, "migrateHints": hintMaps}, nil
		},
	})

	host.GQL.RegisterQuery("platformExportDomains", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.String),
		Description: "YAML backup of the current layer of every app (or only apps); restore with platformImportDomains",
		Args: graphql.FieldConfigArgument{
			"apps": &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			var names []string
			raw, _ := p.Args["apps"].([]any)
			for _, v := range raw {
				if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
					names = append(names, strings.TrimSpace(s))
				}
			}
			return doms.Export(p.Context, names)
		},
	})

	host.GQL.RegisterMutation("platformApplyDomain", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Apply a complete domain document as a new tip revision (full snapshot); overrides compiled-origin entities; soft omits by default",
		Args: graphql.FieldConfigArgument{
			"spec":        &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"dryRun":      &graphql.ArgumentConfig{Type: graphql.Boolean},
			"force":       &graphql.ArgumentConfig{Type: graphql.Boolean, Description: "DROP removed columns/indexes/junctions; allow type rewrites"},
			"migratePre":  &graphql.ArgumentConfig{Type: graphql.String, Description: "Data migration SQL before additive DDL (search_path = app schema)"},
			"migratePost": &graphql.ArgumentConfig{Type: graphql.String, Description: "Data migration SQL after additive DDL"},
			"migrateSql":  &graphql.ArgumentConfig{Type: graphql.String, Description: "Alias of migratePost (compat)"},
			"migrateGo":   &graphql.ArgumentConfig{Type: graphql.String, Description: "Registered Go migration name (post phase)"},
			"noMigrate":   &graphql.ArgumentConfig{Type: graphql.Boolean, Description: "Skip required data-migration prompt"},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			doc, _ := p.Args["spec"].(string)
			dryRun, _ := p.Args["dryRun"].(bool)
			force, _ := p.Args["force"].(bool)
			migratePre, _ := p.Args["migratePre"].(string)
			migratePost, _ := p.Args["migratePost"].(string)
			migrateSQL, _ := p.Args["migrateSql"].(string)
			if strings.TrimSpace(migratePost) == "" {
				migratePost = migrateSQL
			}
			migrateGo, _ := p.Args["migrateGo"].(string)
			noMigrate, _ := p.Args["noMigrate"].(bool)
			action, err := applyAction(p.Context, doms, doc, dryRun)
			if err != nil {
				return nil, err
			}
			if err := require(p, action); err != nil {
				return nil, err
			}
			res, err := doms.ApplyWith(p.Context, doc, SourceGraphQL, ApplyOptions{
				DryRun: dryRun, Force: force, MigratePre: migratePre, MigratePost: migratePost, MigrateGo: migrateGo, NoMigrate: noMigrate,
			})
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	host.GQL.RegisterMutation("platformSetJobs", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Replace jobs on the current domain tip and apply that document. Other sections stay as stored.",
		Args: graphql.FieldConfigArgument{
			"app":    &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"jobs":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "YAML sequence of job documents"},
			"dryRun": &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActUpdate)); err != nil {
				return nil, err
			}
			body, _ := p.Args["jobs"].(string)
			res, err := doms.SetJobs(p.Context, appArg(p), body, ApplyOptions{DryRun: dryRun})
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	host.GQL.RegisterMutation("platformSetWorkflows", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Replace workflows on the current domain tip and apply that document. Other sections stay as stored.",
		Args: graphql.FieldConfigArgument{
			"app":       &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"workflows": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String), Description: "YAML sequence of workflow documents"},
			"dryRun":    &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActUpdate)); err != nil {
				return nil, err
			}
			body, _ := p.Args["workflows"].(string)
			res, err := doms.SetWorkflows(p.Context, appArg(p), body, ApplyOptions{DryRun: dryRun})
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	host.GQL.RegisterMutation("platformRevertDomain", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Append a new tip equal to the document at revision (append-only history)",
		Args: graphql.FieldConfigArgument{
			"app":      &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"revision": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.Int)},
			"dryRun":   &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActUpdate)); err != nil {
				return nil, err
			}
			rev, _ := p.Args["revision"].(int)
			res, err := doms.Revert(p.Context, appArg(p), int64(rev), dryRun)
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	host.GQL.RegisterMutation("platformDeleteDomain", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Soft-clear tip: remounts compiled apps from code, unmounts dynamic apps (data and history kept)",
		Args: graphql.FieldConfigArgument{
			"app":    &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"dryRun": &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActDelete)); err != nil {
				return nil, err
			}
			res, err := doms.Delete(p.Context, appArg(p), dryRun)
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	conflictType := platformConflictType()
	host.GQL.RegisterQuery("platformDomainConflicts", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(conflictType))),
		Description: "Pending rebase conflicts for a compiled app (tip vs incoming code)",
		Args: graphql.FieldConfigArgument{
			"app": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if err := require(p, acl.ActRead); err != nil {
				return nil, err
			}
			cs := doms.Conflicts(appArg(p))
			out := make([]any, 0, len(cs))
			for _, c := range cs {
				var anc any
				if c.Ancestor != "" {
					anc = c.Ancestor
				}
				out = append(out, map[string]any{"path": c.Path, "ancestor": anc, "ours": c.Ours, "theirs": c.Theirs})
			}
			return out, nil
		},
	})

	resolutionType := graphql.NewInputObject(graphql.InputObjectConfig{
		Name: "PlatformDomainConflictResolution",
		Fields: graphql.InputObjectConfigFieldMap{
			"path": &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String)},
			"side": &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String), Description: "ours|theirs"},
		},
	})
	host.GQL.RegisterMutation("platformRebaseDomain", &graphql.Field{
		Type:        graphql.NewNonNull(resultType),
		Description: "Three-way merge tip onto pending/current code; force takes code on every conflict; resolutions pick per path",
		Args: graphql.FieldConfigArgument{
			"app":         &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"force":       &graphql.ArgumentConfig{Type: graphql.Boolean},
			"dryRun":      &graphql.ArgumentConfig{Type: graphql.Boolean},
			"resolutions": &graphql.ArgumentConfig{Type: graphql.NewList(graphql.NewNonNull(resolutionType))},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			force, _ := p.Args["force"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActUpdate)); err != nil {
				return nil, err
			}
			resolve := map[string]string{}
			if raw, ok := p.Args["resolutions"].([]any); ok {
				for _, item := range raw {
					m, _ := item.(map[string]any)
					path, _ := m["path"].(string)
					side, _ := m["side"].(string)
					if path != "" && side != "" {
						resolve[path] = side
					}
				}
			}
			res, err := doms.RebaseWith(p.Context, appArg(p), RebaseOptions{Force: force, DryRun: dryRun, Resolutions: resolve})
			if err != nil {
				return nil, err
			}
			return resultMap(*res), nil
		},
	})

	host.GQL.RegisterMutation("platformImportDomains", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(resultType))),
		Description: "Restore a platformExportDomains bundle; each app tip becomes a new revision",
		Args: graphql.FieldConfigArgument{
			"bundle": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"dryRun": &graphql.ArgumentConfig{Type: graphql.Boolean},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			dryRun, _ := p.Args["dryRun"].(bool)
			if err := require(p, writeAction(dryRun, acl.ActUpdate)); err != nil {
				return nil, err
			}
			if !dryRun {
				if err := require(p, acl.ActCreate); err != nil {
					return nil, err
				}
			}
			bundle, _ := p.Args["bundle"].(string)
			list, err := doms.Import(p.Context, bundle, dryRun)
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(list))
			for _, r := range list {
				out = append(out, resultMap(r))
			}
			return out, nil
		},
	})

	host.GQL.RegisterQuery("platformCatalog", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(platformOperationType()))),
		Args: graphql.FieldConfigArgument{
			"app": &graphql.ArgumentConfig{Type: graphql.String},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			appFilter, _ := p.Args["app"].(string)
			ops, err := Catalog(p.Context, host, strings.TrimSpace(appFilter))
			if err != nil {
				return nil, err
			}
			out := make([]any, 0, len(ops))
			for _, op := range ops {
				out = append(out, operationMap(op))
			}
			return out, nil
		},
	})
}

// applyAction is create for a new app and update for an existing one (read for dry runs).
func applyAction(ctx context.Context, doms *Domains, doc string, dryRun bool) (string, error) {
	if dryRun {
		return acl.ActRead, nil
	}
	spec, err := parseDoc(doc)
	if err != nil {
		return "", err
	}
	ok, err := doms.Exists(ctx, spec.Name)
	if err != nil {
		return "", err
	}
	if !ok {
		return acl.ActCreate, nil
	}
	return acl.ActUpdate, nil
}

func platformDomainType() *graphql.Object {
	str := graphql.NewNonNull(graphql.String)
	integer := graphql.NewNonNull(graphql.Int)
	strList := graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformDomain",
		Fields: graphql.Fields{
			"app":            &graphql.Field{Type: str},
			"kind":           &graphql.Field{Type: str, Description: "compiled (seeded from code) or dynamic (stored tip only)"},
			"title":          &graphql.Field{Type: str},
			"summary":        &graphql.Field{Type: str},
			"spec":           &graphql.Field{Type: str, Description: "Tip domain document (full effective snapshot); apply an edited copy"},
			"layer":          &graphql.Field{Type: str, Description: "Deprecated alias of tip spec"},
			"revision":       &graphql.Field{Type: integer},
			"baseRevision":   &graphql.Field{Type: integer},
			"layerRevision":  &graphql.Field{Type: integer},
			"source":         &graphql.Field{Type: str},
			"updatedAt":      &graphql.Field{Type: graphql.String},
			"loaded":         &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"error":          &graphql.Field{Type: graphql.String},
			"rebaseStatus":   &graphql.Field{Type: graphql.String, Description: "empty | needs_rebase | conflict"},
			"incoming":       &graphql.Field{Type: graphql.String, Description: "Pending compiled app.yaml when rebase is needed"},
			"conflictCount":  &graphql.Field{Type: graphql.Int},
			"migratePending": &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean), Description: "True when a migrate-required tip proposal is stashed"},
			"models":         &graphql.Field{Type: strList},
			"queries":        &graphql.Field{Type: strList},
			"commands":       &graphql.Field{Type: strList},
		},
	})
}

func platformConflictType() *graphql.Object {
	str := graphql.NewNonNull(graphql.String)
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformDomainConflict",
		Fields: graphql.Fields{
			"path":     &graphql.Field{Type: str},
			"ancestor": &graphql.Field{Type: graphql.String},
			"ours":     &graphql.Field{Type: str},
			"theirs":   &graphql.Field{Type: str},
		},
	})
}

func platformRevisionType() *graphql.Object {
	str := graphql.NewNonNull(graphql.String)
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformDomainRevision",
		Fields: graphql.Fields{
			"app":       &graphql.Field{Type: str},
			"revision":  &graphql.Field{Type: graphql.NewNonNull(graphql.Int)},
			"layer":     &graphql.Field{Type: str, Description: "revision (snapshot), or legacy base/overlay"},
			"spec":      &graphql.Field{Type: str, Description: "Stored tip snapshot (full document for revision layer)"},
			"source":    &graphql.Field{Type: str},
			"changes":   &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))},
			"createdAt": &graphql.Field{Type: str},
		},
	})
}

func platformOperationType() *graphql.Object {
	str := graphql.NewNonNull(graphql.String)
	strList := graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))
	inputField := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformOperationInputField",
		Fields: graphql.Fields{
			"name":        &graphql.Field{Type: str},
			"type":        &graphql.Field{Type: str},
			"required":    &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"description": &graphql.Field{Type: graphql.String},
			"values":      &graphql.Field{Type: strList},
			"default":     &graphql.Field{Type: graphql.String},
		},
	})
	arg := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformOperationArg",
		Fields: graphql.Fields{
			"name":        &graphql.Field{Type: str},
			"type":        &graphql.Field{Type: str},
			"required":    &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"description": &graphql.Field{Type: graphql.String},
			"values":      &graphql.Field{Type: strList},
			"default":     &graphql.Field{Type: graphql.String},
			"min":         &graphql.Field{Type: graphql.Int},
			"max":         &graphql.Field{Type: graphql.Int},
			"minLength":   &graphql.Field{Type: graphql.Int},
			"maxLength":   &graphql.Field{Type: graphql.Int},
			"pattern":     &graphql.Field{Type: graphql.String},
			"inputFields": &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(inputField)))},
		},
	})
	var opField *graphql.Object
	opField = graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformOperationField",
		Fields: graphql.FieldsThunk(func() graphql.Fields {
			return graphql.Fields{
				"name":        &graphql.Field{Type: str},
				"type":        &graphql.Field{Type: str},
				"required":    &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
				"values":      &graphql.Field{Type: strList},
				"relation":    &graphql.Field{Type: graphql.String},
				"readonly":    &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
				"computed":    &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
				"default":     &graphql.Field{Type: graphql.String},
				"description": &graphql.Field{Type: graphql.String},
				"fields":      &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(opField)))},
			}
		}),
	})
	transition := graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformOperationLifecycleTransition",
		Fields: graphql.Fields{
			"from":    &graphql.Field{Type: strList},
			"to":      &graphql.Field{Type: strList},
			"command": &graphql.Field{Type: graphql.String},
			"system":  &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
		},
	})
	return graphql.NewObject(graphql.ObjectConfig{
		Name: "PlatformOperation",
		Fields: graphql.Fields{
			"app":             &graphql.Field{Type: str},
			"kind":            &graphql.Field{Type: str},
			"name":            &graphql.Field{Type: str},
			"field":           &graphql.Field{Type: str},
			"operation":       &graphql.Field{Type: str},
			"resource":        &graphql.Field{Type: str},
			"args":            &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(arg)))},
			"returns":         &graphql.Field{Type: str},
			"returnFields":    &graphql.Field{Type: strList},
			"fields":          &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(opField)))},
			"lifecycleField":  &graphql.Field{Type: graphql.String},
			"lifecycle":       &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(transition)))},
			"groupableFields": &graphql.Field{Type: strList},
			"dynamic":         &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"description":     &graphql.Field{Type: graphql.String},
			"model":           &graphql.Field{Type: graphql.String},
		},
	})
}

func domainMap(d DomainInfo) map[string]any {
	var updated any
	if !d.UpdatedAt.IsZero() {
		updated = d.UpdatedAt.UTC().Format(time.RFC3339)
	}
	var errMsg any
	if d.Error != "" {
		errMsg = d.Error
	}
	var incoming any
	if d.Incoming != "" {
		incoming = d.Incoming
	}
	var rebase any
	if d.RebaseStatus != "" {
		rebase = d.RebaseStatus
	}
	return map[string]any{
		"app": d.App, "kind": d.Kind, "title": d.Title, "summary": d.Summary,
		"spec": d.Spec, "layer": d.Layer, "source": d.Source,
		"revision": int(d.Revision), "baseRevision": int(d.BaseRevision), "layerRevision": int(d.LayerRevision),
		"updatedAt": updated, "loaded": d.Loaded, "error": errMsg,
		"rebaseStatus": rebase, "incoming": incoming, "conflictCount": len(d.Conflicts),
		"migratePending": d.MigratePending,
		"models":         nonNil(d.Models), "queries": nonNil(d.Queries), "commands": nonNil(d.Commands),
	}
}

func resultMap(r ApplyResult) map[string]any {
	hints := make([]any, 0, len(r.MigrateHints))
	for _, h := range r.MigrateHints {
		hints = append(hints, map[string]any{"path": h.Path, "hint": h.Hint, "stub": h.Stub})
	}
	return map[string]any{
		"domain": domainMap(r.Domain), "changes": nonNil(r.Changes), "dryRun": r.DryRun,
		"migrateRequired": r.MigrateRequired, "migrateHints": hints,
		"proposedSpec": r.ProposedSpec,
	}
}

func revisionMap(r app.DomainRevision) map[string]any {
	return map[string]any{
		"app": r.App, "revision": int(r.Revision), "layer": r.Layer, "spec": r.Spec,
		"source": r.Source, "changes": nonNil(r.Changes), "createdAt": r.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func operationMap(op Operation) map[string]any {
	args := make([]any, 0, len(op.Args))
	for _, a := range op.Args {
		args = append(args, map[string]any{
			"name": a.Name, "type": a.Type, "required": a.Required,
			"description": a.Description, "values": nonNil(a.Values), "default": nullableString(a.Default),
			"min": nullableInt(a.Min), "max": nullableInt(a.Max),
			"minLength": nullablePositiveInt(a.MinLength), "maxLength": nullablePositiveInt(a.MaxLength),
			"pattern":     nullableString(a.Pattern),
			"inputFields": inputFieldMaps(a.InputFields),
		})
	}
	return map[string]any{
		"app": op.App, "kind": op.Kind, "name": op.Name, "field": op.Field,
		"operation": op.Operation, "resource": op.Resource, "args": args,
		"returns": op.Returns, "returnFields": nonNil(op.ReturnFields),
		"fields":          fieldMaps(op.Fields),
		"lifecycleField":  nullableString(op.LifecycleField),
		"lifecycle":       lifecycleMaps(op.Lifecycle),
		"groupableFields": nonNil(op.GroupableFields),
		"dynamic":         op.Dynamic,
		"description":     nullableString(op.Description), "model": nullableString(op.Model),
	}
}

func fieldMaps(fields []OperationField) []any {
	out := make([]any, 0, len(fields))
	for _, f := range fields {
		out = append(out, map[string]any{
			"name": f.Name, "type": f.Type, "required": f.Required,
			"values": nonNil(f.Values), "relation": nullableString(f.Relation),
			"readonly": f.Readonly, "computed": f.Computed,
			"default": nullableString(f.Default), "description": nullableString(f.Description),
			"fields": fieldMaps(f.Fields),
		})
	}
	return out
}

func lifecycleMaps(transitions []OperationLifecycleTransition) []any {
	out := make([]any, 0, len(transitions))
	for _, t := range transitions {
		out = append(out, map[string]any{
			"from": nonNil(t.From), "to": nonNil(t.To),
			"command": nullableString(t.Command), "system": t.System,
		})
	}
	return out
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func nullableString(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func nullableInt(v *int) any {
	if v == nil {
		return nil
	}
	return *v
}

func nullablePositiveInt(v int) any {
	if v <= 0 {
		return nil
	}
	return v
}

func inputFieldMaps(fields []OperationInputField) []any {
	out := make([]any, 0, len(fields))
	for _, f := range fields {
		out = append(out, map[string]any{
			"name": f.Name, "type": f.Type, "required": f.Required,
			"description": f.Description, "values": nonNil(f.Values), "default": nullableString(f.Default),
		})
	}
	return out
}
