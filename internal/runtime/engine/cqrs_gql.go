package engine

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

func registerCQRS(host *module.Host, spec appspec.AppSpec, models *ModelRegistry, handlers *handlerRegistry, code appspec.AppSpec) error {
	clearAppOps(host, spec.Name)
	objs := map[string]*graphql.Object{}
	for _, m := range spec.Models {
		if m.Virtual {
			obj, err := virtualModelObject(host, spec, m)
			if err != nil {
				return err
			}
			objs[m.Name] = obj
			continue
		}
		svc, err := findModelService(models, m.Name)
		if err != nil {
			return err
		}
		objs[m.Name] = newRecordType(spec, svc)
	}

	for _, q := range spec.Queries {
		fieldName := cqrsFieldName(spec.Name, q.Name)
		resource := acl.QueryResource(spec.Name, fieldName)
		field, err := buildQueryField(host, spec, models, handlers, objs, q, resource)
		if err != nil {
			return err
		}
		// Catalog fields = GraphQL return-type fields (selection set).
		acl.Register(acl.ResourceDescriptor{
			App: spec.Name, Kind: acl.KindQuery, Name: fieldName,
			Resource: resource, Label: q.Name, Actions: acl.CallActions(),
			Fields: graphqlOutputFieldNames(field.Type), Surface: "graphql",
		})
		host.GQL.RegisterQuery(fieldName, field)
		acl.RegisterOperation(resource, acl.ActRead, "graphql", fieldName)

		if model := strings.TrimSpace(q.List); model != "" {
			modelName := model // capture for closures
			countName := fieldName + "Count"
			countResource := acl.QueryResource(spec.Name, countName)
			host.GQL.RegisterQuery(countName, &graphql.Field{
				Type:        graphql.NewNonNull(graphql.Int),
				Args:        listFilterArgs(),
				Description: fmt.Sprintf("Count %s records matching q/searchIn/domain filters.", modelName),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					pr, err := sdkgql.RequireAction(host, acl.ServiceName, p, resource, acl.ActRead)
					if err != nil {
						return nil, err
					}
					rc := RequestContext{Context: p.Context, OrgID: pr.OrgID, UserID: pr.UserID}
					page, err := listCQRSPage(host, spec.Name, models, modelName, rc, parseListPageOpts(p.Args))
					if err != nil {
						return nil, err
					}
					return page.Total, nil
				},
			})
			acl.Register(acl.ResourceDescriptor{
				App: spec.Name, Kind: acl.KindQuery, Name: countName,
				Resource: countResource, Label: q.Name + " count", Actions: acl.CallActions(),
				Surface: "graphql",
			})
			acl.RegisterOperation(countResource, acl.ActRead, "graphql", countName)

			groupsName := fieldName + "Groups"
			groupsResource := acl.QueryResource(spec.Name, groupsName)
			host.GQL.RegisterQuery(groupsName, &graphql.Field{
				Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(groupBucketType(spec.Name)))),
				Args:        listPageArgs(),
				Description: fmt.Sprintf("Group %s records by groupBy fields (matching q/searchIn/domain); returns values and count buckets.", modelName),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					pr, err := sdkgql.RequireAction(host, acl.ServiceName, p, resource, acl.ActRead)
					if err != nil {
						return nil, err
					}
					rc := RequestContext{Context: p.Context, OrgID: pr.OrgID, UserID: pr.UserID}
					return groupsCQRS(host, spec.Name, models, modelName, rc, parseListPageOpts(p.Args))
				},
			})
			acl.Register(acl.ResourceDescriptor{
				App: spec.Name, Kind: acl.KindQuery, Name: groupsName,
				Resource: groupsResource, Label: q.Name + " groups", Actions: acl.CallActions(),
				Surface: "graphql",
			})
			acl.RegisterOperation(groupsResource, acl.ActRead, "graphql", groupsName)
		}
	}

	for _, c := range spec.Commands {
		cmd := c
		if handlers.command(c.Name) != nil {
			if bc, ok := commandByName(code, c.Name); ok {
				cmd = bc
			}
		}
		fieldName := cqrsFieldName(spec.Name, c.Name)
		resource := acl.CommandResource(spec.Name, fieldName)
		field, err := buildCommandField(host, spec, models, handlers, objs, cmd, resource)
		if err != nil {
			return err
		}
		// Catalog fields = GraphQL input arguments for the mutation.
		acl.Register(acl.ResourceDescriptor{
			App: spec.Name, Kind: acl.KindCommand, Name: fieldName,
			Resource: resource, Label: c.Name, Actions: acl.CallActions(),
			Fields: graphqlArgNames(field.Args), Surface: "graphql",
		})
		host.GQL.RegisterMutation(fieldName, field)
		acl.RegisterOperation(resource, acl.ActExecute, "graphql", fieldName)
		RegisterGqlCommandAlias(host, spec.Name, fieldName, cmd.Name)
	}
	return nil
}

// graphqlOutputFieldNames returns object field names for a GraphQL output type
// (unwrapping NonNull / List). Scalars and other non-object types yield nil.
func graphqlOutputFieldNames(t graphql.Output) []string {
	for t != nil {
		switch typed := t.(type) {
		case *graphql.NonNull:
			t = typed.OfType
		case *graphql.List:
			t = typed.OfType
		case *graphql.Object:
			fields := typed.Fields()
			out := make([]string, 0, len(fields))
			for name := range fields {
				if n := strings.TrimSpace(name); n != "" {
					out = append(out, n)
				}
			}
			sort.Strings(out)
			return out
		default:
			return nil
		}
	}
	return nil
}

func graphqlArgNames(args graphql.FieldConfigArgument) []string {
	if len(args) == 0 {
		return nil
	}
	out := make([]string, 0, len(args))
	for name := range args {
		if n := strings.TrimSpace(name); n != "" {
			out = append(out, n)
		}
	}
	sort.Strings(out)
	return out
}

func buildQueryField(
	host *module.Host,
	spec appspec.AppSpec,
	models *ModelRegistry,
	handlers *handlerRegistry,
	objs map[string]*graphql.Object,
	q appspec.QuerySpec,
	resource string,
) (*graphql.Field, error) {
	if model := strings.TrimSpace(q.List); model != "" {
		obj := objs[model]
		if obj == nil {
			return nil, fmt.Errorf("query %q: missing type for model %q", q.Name, model)
		}
		modelName := model
		return &graphql.Field{
			Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(obj))),
			Args:        listPageArgs(),
			Description: fmt.Sprintf("List %s records. Supports quick search (q/searchIn), domain filters, groupBy, orderBy, page/pageSize.", modelName),
			Resolve: opResolve(host, spec.Name, KindQuery, q.Name, resource, acl.ActRead, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				rc := RequestContext{Context: ctx, OrgID: orgID, UserID: userID}
				page, err := listCQRSPage(host, spec.Name, models, modelName, rc, parseListPageOpts(args))
				if err != nil {
					return nil, err
				}
				if page.Items == nil {
					page.Items = []Record{}
				}
				return page.Items, nil
			}),
		}, nil
	}
	if model := strings.TrimSpace(q.Get); model != "" {
		obj := objs[model]
		if obj == nil {
			return nil, fmt.Errorf("query %q: missing type for model %q", q.Name, model)
		}
		modelName := model
		return &graphql.Field{
			Type:        obj,
			Args:        graphql.FieldConfigArgument{"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)}},
			Description: fmt.Sprintf("Get one %s record by id.", modelName),
			Resolve: opResolve(host, spec.Name, KindQuery, q.Name, resource, acl.ActRead, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				id, _ := args["id"].(string)
				rc := RequestContext{Context: ctx, OrgID: orgID, UserID: userID}
				if rec, handled, err := lookupRegisteredRecord(host, spec.Name, modelName, rc, id); handled {
					return rec, err
				}
				if models == nil {
					return nil, fmt.Errorf("model %q: not registered", modelName)
				}
				return models.Get(ctx, orgID, modelName, id)
			}),
		}, nil
	}

	fn := handlers.query(q.Name)
	if fn == nil {
		return nil, fmt.Errorf("query %q: no list/get shorthand and no Go handler registered", q.Name)
	}
	outType, err := cqrsReturnType(spec, objs, q.Returns, q.Args)
	if err != nil {
		return nil, fmt.Errorf("query %q: %w", q.Name, err)
	}
	return &graphql.Field{
		Type: outType,
		Args: fieldSpecsArgs(q.Args, true),
		Resolve: opResolve(host, spec.Name, KindQuery, q.Name, resource, acl.ActRead, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
			return fn(HandlerCtx{
				Context: ctx, OrgID: orgID, UserID: userID,
				Models: models, Host: host, Spec: spec,
			}, args)
		}),
	}, nil
}

func commandByName(spec appspec.AppSpec, name string) (appspec.CommandSpec, bool) {
	for _, c := range spec.Commands {
		if c.Name == name {
			return c, true
		}
	}
	return appspec.CommandSpec{}, false
}

func buildCommandField(
	host *module.Host,
	spec appspec.AppSpec,
	models *ModelRegistry,
	handlers *handlerRegistry,
	objs map[string]*graphql.Object,
	c appspec.CommandSpec,
	resource string,
) (*graphql.Field, error) {
	if fn := handlers.command(c.Name); fn != nil {
		outType, err := cqrsReturnType(spec, objs, c.Returns, c.Args)
		if err != nil {
			return nil, fmt.Errorf("command %q: %w", c.Name, err)
		}
		return &graphql.Field{
			Type: outType,
			Args: fieldSpecsArgs(c.Args, true),
			Resolve: opResolve(host, spec.Name, KindCommand, c.Name, resource, acl.ActExecute, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				return fn(HandlerCtx{
					Context: ctx, OrgID: orgID, UserID: userID,
					Models: models, Host: host, Spec: spec,
				}, args)
			}),
		}, nil
	}
	if model := strings.TrimSpace(c.Create); model != "" {
		obj := objs[model]
		m, ok := modelByName(spec, model)
		if !ok || obj == nil {
			return nil, fmt.Errorf("command %q: unknown model %q", c.Name, model)
		}
		modelName := model
		return &graphql.Field{
			Type: graphql.NewNonNull(obj),
			Args: fieldArgs(m, true),
			Resolve: opResolve(host, spec.Name, KindCommand, c.Name, resource, acl.ActExecute, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				return models.Create(WithInternalWrite(ctx), orgID, userID, modelName, args)
			}),
		}, nil
	}
	if model := strings.TrimSpace(c.Update); model != "" {
		if len(c.Args) > 0 {
			return buildCommandPatchField(host, spec, models, handlers, objs, c, resource, model)
		}
		obj := objs[model]
		m, ok := modelByName(spec, model)
		if !ok || obj == nil {
			return nil, fmt.Errorf("command %q: unknown model %q", c.Name, model)
		}
		modelName := model
		return &graphql.Field{
			Type: graphql.NewNonNull(obj),
			Args: withIDArgs(fieldArgs(m, false)),
			Resolve: opResolve(host, spec.Name, KindCommand, c.Name, resource, acl.ActExecute, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				id, _ := args["id"].(string)
				fields := map[string]any{}
				for k, v := range args {
					if k == "id" {
						continue
					}
					fields[k] = v
				}
				return models.Update(WithInternalWrite(ctx), orgID, modelName, id, fields)
			}),
		}, nil
	}
	if model := strings.TrimSpace(c.Delete); model != "" {
		if _, ok := modelByName(spec, model); !ok {
			return nil, fmt.Errorf("command %q: unknown model %q", c.Name, model)
		}
		modelName := model
		return &graphql.Field{
			Type: graphql.NewNonNull(graphql.Boolean),
			Args: graphql.FieldConfigArgument{
				"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			},
			Resolve: opResolve(host, spec.Name, KindCommand, c.Name, resource, acl.ActExecute, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				id, _ := args["id"].(string)
				if err := models.Delete(WithInternalWrite(ctx), orgID, modelName, id); err != nil {
					return nil, err
				}
				return true, nil
			}),
		}, nil
	}

	modelSet := map[string]struct{}{}
	for _, m := range spec.Models {
		modelSet[m.Name] = struct{}{}
	}
	if patchModel, ok := c.PatchModel(modelSet); ok {
		return buildCommandPatchField(host, spec, models, handlers, objs, c, resource, patchModel)
	}

	return nil, fmt.Errorf("command %q: no create/update/delete shorthand and no Go handler registered", c.Name)
}

func buildCommandPatchField(
	host *module.Host,
	spec appspec.AppSpec,
	models *ModelRegistry,
	_ *handlerRegistry,
	objs map[string]*graphql.Object,
	c appspec.CommandSpec,
	resource string,
	modelName string,
) (*graphql.Field, error) {
	obj := objs[modelName]
	if obj == nil {
		return nil, fmt.Errorf("command %q: unknown model %q", c.Name, modelName)
	}
	outType, err := cqrsReturnType(spec, objs, c.Returns, c.Args)
	if err != nil {
		return nil, fmt.Errorf("command %q: %w", c.Name, err)
	}
	if outType == nil {
		outType = obj
	}
	return &graphql.Field{
		Type: outType,
		Args: fieldSpecsArgs(c.Args, true),
		Resolve: opResolve(host, spec.Name, KindCommand, c.Name, resource, acl.ActExecute, func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
			id := strings.TrimSpace(fmt.Sprint(args["id"]))
			if id == "" {
				return nil, fmt.Errorf("id is required")
			}

			modelSpec, _ := modelByName(spec, modelName)
			_, _, hasTransition := modelSpec.LifecycleTransitionForCommand(c.Name)
			lifecycleField, hasLifecycle := modelSpec.LifecycleField()
			touchesLifecycle := false
			if hasLifecycle {
				for _, arg := range c.Args {
					if arg.Name == lifecycleField.Name {
						touchesLifecycle = true
						break
					}
				}
			}
			needsRecord := c.Criteria.Active() || hasTransition || touchesLifecycle

			var rec Record
			var err error
			if needsRecord {
				rec, err = models.loadCommandRecord(ctx, orgID, modelName, id)
				if err != nil {
					return nil, err
				}
			}

			if c.Criteria.Active() {
				if err := enforceCommandCriteria(c.Criteria, rec, orgID, userID); err != nil {
					return nil, err
				}
			}

			fields := commandPatchFields(c.Args, args)
			if hasTransition {
				if err := validateLifecycleTransition(modelSpec, c.Name, rec, fields); err != nil {
					return nil, err
				}
			}
			if touchesLifecycle && hasLifecycle {
				from := strings.TrimSpace(fmt.Sprint(rec[lifecycleField.Name]))
				to := strings.TrimSpace(fmt.Sprint(fields[lifecycleField.Name]))
				if to != "" && to != from {
					if err := checkLifecycleGuards(LifecycleTransition{
						Context: ctx, Host: host, OrgID: orgID,
						App: spec.Name, Model: modelName, RecordID: id,
						Field: lifecycleField.Name, From: from, To: to, Record: rec,
					}); err != nil {
						return nil, err
					}
				}
			}

			ctx = WithCommandPatch(WithInternalWrite(ctx))
			return models.Update(ctx, orgID, modelName, id, fields)
		}),
	}, nil
}

func commandPatchFields(argSpecs []appspec.FieldSpec, args map[string]any) map[string]any {
	fields := map[string]any{}
	for _, f := range argSpecs {
		if f.Name == "id" {
			continue
		}
		if v, ok := args[f.Name]; ok && v != nil && fmt.Sprint(v) != "" {
			fields[f.Name] = v
			continue
		}
		if f.Default != nil {
			fields[f.Name] = f.Default
		}
	}
	return fields
}

func opResolve(host *module.Host, app, kind, name, resource, action string, fn OpFunc) graphql.FieldResolveFn {
	call := registerAndResolve(host, app, kind, name, resource, action, fn)
	return func(p graphql.ResolveParams) (any, error) {
		pr, err := sdkgql.RequireAction(host, acl.ServiceName, p, resource, action)
		if err != nil {
			return nil, err
		}
		return call(p.Context, pr.OrgID, pr.UserID, p.Args)
	}
}

func fieldSpecsArgs(fields []appspec.FieldSpec, requiredOnly bool) graphql.FieldConfigArgument {
	args := graphql.FieldConfigArgument{}
	for _, f := range fields {
		gqlType := gqlInputType(f)
		if requiredOnly && f.Required && f.Default == nil {
			args[f.Name] = &graphql.ArgumentConfig{Type: graphql.NewNonNull(gqlType)}
		} else {
			args[f.Name] = &graphql.ArgumentConfig{Type: gqlType}
		}
	}
	return args
}

func cqrsReturnType(spec appspec.AppSpec, objs map[string]*graphql.Object, returns string, args []appspec.FieldSpec) (graphql.Output, error) {
	returns = strings.TrimSpace(returns)
	switch {
	case returns == "" || returns == "bool" || returns == "boolean":
		if returns == "" && len(args) == 0 {
			return graphql.NewNonNull(graphql.Boolean), nil
		}
		if returns == "bool" || returns == "boolean" {
			return graphql.NewNonNull(graphql.Boolean), nil
		}
	case returns == "int":
		return graphql.NewNonNull(graphql.Int), nil
	case returns == "string":
		return graphql.NewNonNull(graphql.String), nil
	}
	if strings.HasSuffix(returns, "[]") {
		model := strings.TrimSuffix(returns, "[]")
		obj := objs[model]
		if obj == nil {
			return nil, fmt.Errorf("unknown return model %q", model)
		}
		return graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(obj))), nil
	}
	if obj := objs[returns]; obj != nil {
		return obj, nil
	}
	if returns == "" {
		return graphql.NewNonNull(graphql.Boolean), nil
	}
	return nil, fmt.Errorf("unsupported returns %q (use model, model[], int, bool, string)", returns)
}

// cqrsBindingsForModel returns GraphQL field names bound to a model via shorthand.
func cqrsBindingsForModel(spec appspec.AppSpec, model string) (list, get, create, update, del string) {
	for _, q := range spec.Queries {
		if q.List == model {
			list = cqrsFieldName(spec.Name, q.Name)
		}
		if q.Get == model {
			get = cqrsFieldName(spec.Name, q.Name)
		}
	}
	for _, c := range spec.Commands {
		if c.Create == model {
			create = cqrsFieldName(spec.Name, c.Name)
		}
		if c.Update == model {
			update = cqrsFieldName(spec.Name, c.Name)
		}
		if c.Delete == model {
			del = cqrsFieldName(spec.Name, c.Name)
		}
	}
	return
}

// virtualModelObject builds a GraphQL type for virtual (non-Postgres) models.
// Prefer RegisterModel.ObjectType when present.
func virtualModelObject(host *module.Host, spec appspec.AppSpec, m appspec.ModelSpec) (*graphql.Object, error) {
	if rm, ok := registeredModelByName(host, spec.Name, m.Name); ok && rm.ObjectType != nil {
		return rm.ObjectType, nil
	}
	fields := graphql.Fields{
		"id": &graphql.Field{Type: graphql.NewNonNull(graphql.ID), Resolve: mapField("id")},
	}
	for _, f := range m.Fields {
		gqlType := gqlInputType(f)
		if f.Required {
			gqlType = graphql.NewNonNull(gqlType)
		}
		fields[f.Name] = &graphql.Field{Type: gqlType, Resolve: mapField(f.Name)}
	}
	return graphql.NewObject(graphql.ObjectConfig{
		Name:   typeName(spec, m),
		Fields: fields,
	}), nil
}

// lookupRegisteredRecord reads one row from a RegisterModel handler.
// handled is false when the model is not code-backed.
func lookupRegisteredRecord(host *module.Host, app, model string, rc RequestContext, id string) (any, bool, error) {
	rm, ok := registeredModelByName(host, app, model)
	if !ok {
		return nil, false, nil
	}
	if rm.Get != nil {
		rec, err := rm.Get(rc, id)
		return rec, true, err
	}
	if rm.List == nil {
		return nil, false, nil
	}
	list, err := rm.List(rc)
	if err != nil {
		return nil, true, err
	}
	for _, item := range list {
		rec := anyToRecord(item)
		if rec == nil {
			continue
		}
		if fmt.Sprint(rec["id"]) == id {
			return rec, true, nil
		}
	}
	return nil, true, fmt.Errorf("record not found: %s/%s", model, id)
}

// listCQRSPage prefers a RegisteredModel List (virtual / code-backed), else ModelRegistry.
func listCQRSPage(host *module.Host, app string, models *ModelRegistry, model string, rc RequestContext, opts ListPageOpts) (ListPageResult, error) {
	opts = opts.Normalize()
	if rm, ok := registeredModelByName(host, app, model); ok && rm.List != nil {
		list, err := rm.List(rc)
		if err != nil {
			return ListPageResult{}, err
		}
		if list == nil {
			list = []any{}
		}
		list = filterAnyRecords(list, opts)
		list = sortAnyRecords(list, opts)
		items, total := sliceAnyPage(list, opts)
		out := make([]Record, 0, len(items))
		for _, item := range items {
			if rec := anyToRecord(item); rec != nil {
				out = append(out, rec)
			}
		}
		page := opts.Page
		pageSize := opts.PageSize
		if pageSize <= 0 {
			page, pageSize = 1, total
		}
		return ListPageResult{Items: out, Total: total, Page: page, PageSize: pageSize}, nil
	}
	if models == nil {
		return ListPageResult{}, fmt.Errorf("model %q: not registered (virtual models require RegisterModel)", model)
	}
	return models.ListPage(rc.Context, rc.OrgID, model, opts)
}

func sortAnyRecords(items []any, opts ListPageOpts) []any {
	terms := parseOrderTerms(opts.OrderBy)
	if len(opts.GroupBy) == 0 && len(terms) == 0 {
		return items
	}
	keys := make([]sortKey, 0, len(opts.GroupBy)+len(terms))
	for _, f := range opts.GroupBy {
		keys = append(keys, sortKey{field: f})
	}
	for _, term := range terms {
		keys = append(keys, sortKey{field: term.field, desc: term.desc})
	}
	out := append([]any(nil), items...)
	sort.SliceStable(out, func(i, j int) bool {
		ra, rb := anyToRecord(out[i]), anyToRecord(out[j])
		if ra == nil || rb == nil {
			return false
		}
		return compareRecordKeys(ra, rb, keys) < 0
	})
	return out
}

func groupsCQRS(host *module.Host, app string, models *ModelRegistry, model string, rc RequestContext, opts ListPageOpts) ([]GroupBucket, error) {
	opts = opts.Normalize()
	if len(opts.GroupBy) == 0 {
		return nil, fmt.Errorf("groupBy is required (e.g. groupBy=status); run describe on the list query for fields")
	}
	if rm, ok := registeredModelByName(host, app, model); ok && rm.List != nil {
		list, err := rm.List(rc)
		if err != nil {
			return nil, err
		}
		list = filterAnyRecords(list, ListPageOpts{
			Domain: opts.Domain, Q: opts.Q, SearchIn: opts.SearchIn,
		})
		return groupAnyRecords(list, opts.GroupBy), nil
	}
	if models == nil {
		return nil, fmt.Errorf("model %q: not registered", model)
	}
	return models.Groups(rc.Context, rc.OrgID, model, opts)
}

func groupAnyRecords(list []any, groupBy []string) []GroupBucket {
	counts := map[string]*GroupBucket{}
	order := []string{}
	for _, item := range list {
		rec := anyToRecord(item)
		if rec == nil {
			continue
		}
		vals := make([]string, len(groupBy))
		for i, f := range groupBy {
			vals[i] = fmt.Sprint(rec[f])
			if vals[i] == "<nil>" {
				vals[i] = ""
			}
		}
		key := strings.Join(vals, "\x1f")
		if b, ok := counts[key]; ok {
			b.Count++
		} else {
			b := &GroupBucket{Values: vals, Count: 1}
			counts[key] = b
			order = append(order, key)
		}
	}
	out := make([]GroupBucket, 0, len(order))
	for _, k := range order {
		out = append(out, *counts[k])
	}
	return out
}
