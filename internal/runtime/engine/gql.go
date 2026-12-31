package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/extension"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

// RegisterCatalogQueries registers standard {app}Ping / Views / Menus / ViewSlots
// queries from the app spec. Used by the engine and by hybrid apps (e.g. auth).
func RegisterCatalogQueries(host *module.Host, spec appspec.AppSpec) {
	registerBasics(host, spec)
}

// RegisterPing adds the standard {app}Ping health query (ACL-guarded via identity.query.{app}Ping).
func RegisterPing(host *module.Host, spec appspec.AppSpec) {
	app := spec.Name
	queryName := camel(app) + "Ping"
	resource := acl.QueryResource(app, queryName)
	host.GQL.RegisterQuery(queryName, &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequireAction(host, acl.ServiceName, p, resource, acl.ActRead); err != nil {
				return nil, err
			}
			return app + " ok", nil
		},
	})
}

func registerBasics(host *module.Host, spec appspec.AppSpec) {
	RegisterPing(host, spec)

	viewType := newViewType(pascal(spec.Name)+"View", host)
	host.GQL.RegisterQuery(camel(spec.Name)+"Views", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(viewType))),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			return viewCatalog(host, spec), nil
		},
	})

	menuType := newMenuType(pascal(spec.Name) + "Menu")
	host.GQL.RegisterQuery(camel(spec.Name)+"Menus", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(menuType))),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			menus := menuCatalog(spec)
			return FilterMenuCatalog(p.Context, host, spec.Name, menus)
		},
	})

	slotType := newViewSlotType(pascal(spec.Name) + "ViewSlot")
	host.GQL.RegisterQuery(camel(spec.Name)+"ViewSlots", &graphql.Field{
		Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(slotType))),
		Args: graphql.FieldConfigArgument{
			"view": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			if _, err := sdkgql.RequirePrincipal(p); err != nil {
				return nil, err
			}
			view, _ := p.Args["view"].(string)
			return extension.ViewSlotsFor(spec.Name, view), nil
		},
	})
}

func registerModelGQL(host *module.Host, spec appspec.AppSpec, svc *modelService) {
	obj := newRecordType(spec, svc)
	// Models are not client ACL resources; enforcement stays inside modelService.
	// GraphQL only requires a session.
	listFieldName := listName(spec, svc.model)
	crud := sdkgql.CRUDSpec{
		ListName: listFieldName,
		ListField: &graphql.Field{
			Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(obj))),
			Args:        listPageArgs(),
			Description: fmt.Sprintf("List %s records. Supports quick search (q/searchIn), domain filters, groupBy, orderBy, page/pageSize.", svc.model.Name),
			Resolve: func(p graphql.ResolveParams) (any, error) {
				pr, err := sdkgql.RequirePrincipal(p)
				if err != nil {
					return nil, err
				}
				page, err := svc.ListPage(p.Context, pr.OrgID, parseListPageOpts(p.Args))
				if err != nil {
					return nil, err
				}
				if page.Items == nil {
					page.Items = []Record{}
				}
				return page.Items, nil
			},
		},
		GetName: getName(spec, svc.model),
		GetField: &graphql.Field{
			Type: obj,
			Args: graphql.FieldConfigArgument{
				"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				pr, err := sdkgql.RequirePrincipal(p)
				if err != nil {
					return nil, err
				}
				id, _ := p.Args["id"].(string)
				return svc.Get(p.Context, pr.OrgID, id)
			},
		},
	}
	if !svc.model.Internal {
		crud.CreateName = createName(spec, svc.model)
		crud.CreateField = &graphql.Field{
			Type: graphql.NewNonNull(obj),
			Args: fieldArgs(svc.model, true),
			Resolve: func(p graphql.ResolveParams) (any, error) {
				pr, err := sdkgql.RequirePrincipal(p)
				if err != nil {
					return nil, err
				}
				return svc.Create(p.Context, pr.OrgID, pr.UserID, p.Args)
			},
		}
		crud.UpdateName = updateName(spec, svc.model)
		crud.UpdateField = &graphql.Field{
			Type: graphql.NewNonNull(obj),
			Args: withIDArgs(fieldArgs(svc.model, false)),
			Resolve: func(p graphql.ResolveParams) (any, error) {
				pr, err := sdkgql.RequirePrincipal(p)
				if err != nil {
					return nil, err
				}
				id, _ := p.Args["id"].(string)
				fields := map[string]any{}
				for k, v := range p.Args {
					if k == "id" {
						continue
					}
					fields[k] = v
				}
				return svc.Update(p.Context, pr.OrgID, id, fields)
			},
		}
		crud.DeleteName = deleteName(spec, svc.model)
		crud.DeleteField = &graphql.Field{
			Type: graphql.NewNonNull(graphql.Boolean),
			Args: graphql.FieldConfigArgument{
				"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
			},
			Resolve: func(p graphql.ResolveParams) (any, error) {
				pr, err := sdkgql.RequirePrincipal(p)
				if err != nil {
					return nil, err
				}
				id, _ := p.Args["id"].(string)
				if err := svc.Delete(p.Context, pr.OrgID, id); err != nil {
					return nil, err
				}
				return true, nil
			},
		}
		registerBatchCRUD(host, spec, svc, crud)
	}
	sdkgql.RegisterCRUD(host.GQL, crud)
	host.GQL.RegisterQuery(listFieldName+"Count", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.Int),
		Args:        listFilterArgs(),
		Description: fmt.Sprintf("Count %s records matching q/searchIn/domain filters.", svc.model.Name),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			return svc.CountOpts(p.Context, pr.OrgID, parseListPageOpts(p.Args))
		},
	})
	host.GQL.RegisterQuery(listFieldName+"Groups", &graphql.Field{
		Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(groupBucketType(spec.Name)))),
		Args:        listPageArgs(),
		Description: fmt.Sprintf("Group %s records by groupBy fields (matching q/searchIn/domain); returns values and count buckets.", svc.model.Name),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			pr, err := sdkgql.RequirePrincipal(p)
			if err != nil {
				return nil, err
			}
			return svc.Groups(p.Context, pr.OrgID, parseListPageOpts(p.Args))
		},
	})
}

// registerBatchCRUD exposes model CRUD on the generic batch-save registry.
func registerBatchCRUD(
	host *module.Host,
	spec appspec.AppSpec,
	svc *modelService,
	crud sdkgql.CRUDSpec,
) {
	if crud.CreateName != "" {
		RegisterOp(spec.Name, KindCommand, crud.CreateName, "", "", host,
			func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				return svc.Create(ctx, orgID, userID, args)
			})
		RegisterGqlCommandAlias(host, spec.Name, crud.CreateName, crud.CreateName)
	}
	if crud.UpdateName != "" {
		RegisterOp(spec.Name, KindCommand, crud.UpdateName, "", "", host,
			func(ctx context.Context, orgID, userID string, args map[string]any) (any, error) {
				id, _ := args["id"].(string)
				fields := map[string]any{}
				for k, v := range args {
					if k != "id" {
						fields[k] = v
					}
				}
				return svc.Update(ctx, orgID, id, fields)
			})
		RegisterGqlCommandAlias(host, spec.Name, crud.UpdateName, crud.UpdateName)
	}
	if crud.DeleteName != "" {
		RegisterOp(spec.Name, KindCommand, crud.DeleteName, "", "", host,
			func(ctx context.Context, orgID, _ string, args map[string]any) (any, error) {
				id, _ := args["id"].(string)
				if err := svc.Delete(ctx, orgID, id); err != nil {
					return nil, err
				}
				return true, nil
			})
		RegisterGqlCommandAlias(host, spec.Name, crud.DeleteName, crud.DeleteName)
	}
}

func fieldArgs(model appspec.ModelSpec, requiredOnly bool) graphql.FieldConfigArgument {
	args := graphql.FieldConfigArgument{}
	for _, f := range model.Fields {
		if f.Readonly || !f.Stored() || f.Computed() {
			continue
		}
		gqlType := gqlInputType(f)
		if requiredOnly {
			if f.Required && f.Default == nil {
				args[f.Name] = &graphql.ArgumentConfig{Type: graphql.NewNonNull(gqlType)}
			} else {
				args[f.Name] = &graphql.ArgumentConfig{Type: gqlType}
			}
		} else {
			args[f.Name] = &graphql.ArgumentConfig{Type: gqlType}
		}
	}
	return args
}

func withIDArgs(args graphql.FieldConfigArgument) graphql.FieldConfigArgument {
	out := graphql.FieldConfigArgument{
		"id": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.ID)},
	}
	for k, v := range args {
		out[k] = v
	}
	return out
}

func gqlInputType(f appspec.FieldSpec) graphql.Output {
	switch f.CanonicalType() {
	case appspec.TypeInt:
		return graphql.Int
	case appspec.TypeNumber:
		return graphql.Float
	case appspec.TypeBool:
		return graphql.Boolean
	case appspec.TypeMany2One:
		return graphql.ID
	case appspec.TypeMany2Many, appspec.TypeOne2Many:
		return graphql.NewList(graphql.NewNonNull(graphql.ID))
	default:
		if f.Name == "id" {
			return graphql.ID
		}
		return graphql.String
	}
}

func newRecordType(spec appspec.AppSpec, svc *modelService) *graphql.Object {
	model := svc.model
	fields := graphql.Fields{
		"id":        &graphql.Field{Type: graphql.NewNonNull(graphql.ID), Resolve: mapField("id")},
		"orgId":     &graphql.Field{Type: graphql.NewNonNull(graphql.ID), Resolve: mapField("orgId")},
		"authorId":  &graphql.Field{Type: graphql.NewNonNull(graphql.ID), Resolve: mapField("authorId")},
		"deleted":   &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean), Resolve: mapField("deleted")},
		"createdAt": &graphql.Field{Type: graphql.NewNonNull(graphql.String), Resolve: mapField("createdAt")},
		"updatedAt": &graphql.Field{Type: graphql.NewNonNull(graphql.String), Resolve: mapField("updatedAt")},
	}
	if !model.ContextDisabled("organization") {
		fields["organization"] = &graphql.Field{Type: graphql.NewNonNull(graphql.ID), Resolve: mapField("organization")}
	}
	if !model.ContextDisabled("modifiedAt") {
		fields["modifiedAt"] = &graphql.Field{Type: graphql.NewNonNull(graphql.String), Resolve: mapField("modifiedAt")}
	}
	for _, f := range model.Fields {
		fields[f.Name] = recordField(spec, svc, f)
	}
	return graphql.NewObject(graphql.ObjectConfig{
		Name:   typeName(spec, model),
		Fields: fields,
	})
}

func recordField(spec appspec.AppSpec, svc *modelService, f appspec.FieldSpec) *graphql.Field {
	gqlType := gqlInputType(f)
	if f.Required || f.CanonicalType() == appspec.TypeOne2Many || f.CanonicalType() == appspec.TypeMany2Many {
		gqlType = graphql.NewNonNull(gqlType)
	}
	if f.CanonicalType() == appspec.TypeOne2Many {
		return &graphql.Field{
			Type: gqlType,
			Resolve: func(p graphql.ResolveParams) (any, error) {
				return resolveOne2Many(p, spec, svc, f)
			},
		}
	}
	return &graphql.Field{
		Type:    gqlType,
		Resolve: mapField(f.Name),
	}
}

func resolveOne2Many(p graphql.ResolveParams, spec appspec.AppSpec, svc *modelService, f appspec.FieldSpec) (any, error) {
	rec, ok := p.Source.(Record)
	if !ok {
		if m, ok := p.Source.(map[string]any); ok {
			rec = Record(m)
		} else {
			return []string{}, nil
		}
	}
	ref, ok := f.ResolveRelation(spec.Name)
	if !ok || svc == nil {
		return []string{}, nil
	}
	orgID := str(rec["orgId"])
	id := str(rec["id"])
	var (
		rows []Record
		err  error
	)
	if ref.App == spec.Name && svc.registry != nil {
		rows, err = svc.registry.ListBy(p.Context, orgID, ref.Model, f.Inverse, id)
	} else if svc.host != nil {
		other, lookupErr := ModelsFromHost(svc.host, ref.App)
		if lookupErr != nil {
			return nil, lookupErr
		}
		rows, err = other.ListBy(p.Context, orgID, ref.Model, f.Inverse, id)
	}
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, str(row["id"]))
	}
	return ids, nil
}

func mapField(key string) graphql.FieldResolveFn {
	return func(p graphql.ResolveParams) (any, error) {
		rec, ok := p.Source.(Record)
		if !ok {
			if m, ok := p.Source.(map[string]any); ok {
				rec = Record(m)
			} else {
				return nil, fmt.Errorf("unexpected source type %T", p.Source)
			}
		}
		return rec[key], nil
	}
}

func viewCatalog(host *module.Host, spec appspec.AppSpec) []views.View {
	out := make([]views.View, 0, (len(spec.Models)+len(registeredModels(host, spec.Name)))*2)
	seen := map[string]struct{}{}
	for _, m := range spec.Models {
		list := buildListView(spec, m)
		if rm, ok := registeredModelByName(host, spec.Name, m.Name); ok {
			if len(rm.ListColumns) > 0 {
				list = buildListViewFromRegistered(rm)
				applyCQRSBindings(&list, spec, m.Name)
			}
		}
		out = append(out, list)
		includeForm := (!m.Internal || spec.HasCQRS()) && !m.Virtual
		if includeForm {
			form := buildFormView(spec, m)
			if rm, ok := registeredModelByName(host, spec.Name, m.Name); ok {
				if len(rm.Fields) > 0 {
					form = buildFormViewFromRegistered(rm)
					applyCQRSBindings(&form, spec, m.Name)
				}
			}
			out = append(out, form)
		}
		seen[m.Name] = struct{}{}
	}
	for _, m := range registeredModels(host, spec.Name) {
		if _, ok := seen[m.Name]; ok {
			continue
		}
		out = append(out, buildListViewFromRegistered(m), buildFormViewFromRegistered(m))
	}
	return appendDeclaredViews(spec, out)
}

func applyCQRSBindings(v *views.View, spec appspec.AppSpec, model string) {
	if v == nil || !spec.HasCQRS() {
		return
	}
	list, get, create, update, del := cqrsBindingsForModel(spec, model)
	v.ListQuery, v.GetQuery = list, get
	v.CreateCommand, v.UpdateCommand, v.DeleteCommand = create, update, del
}

func filterPresetsFromModel(m appspec.ModelSpec) []views.FilterPreset {
	return filterPresetsFromList(m.Filters)
}

func filterPresetsFromList(presets []appspec.FilterPresetSpec) []views.FilterPreset {
	if len(presets) == 0 {
		return nil
	}
	out := make([]views.FilterPreset, 0, len(presets))
	for _, p := range presets {
		domain, err := appspec.EncodeFilterDomain(p.Domain)
		if err != nil {
			continue
		}
		out = append(out, views.FilterPreset{
			ID:       p.ID,
			Label:    p.Label,
			LabelKey: p.LabelKey,
			Domain:   domain,
			Q:        p.Q,
			SearchIn: append([]string{}, p.SearchIn...),
			GroupBy:  append([]string{}, p.GroupBy...),
		})
	}
	return out
}

func chartPresetsFromModel(m appspec.ModelSpec) []views.ChartPreset {
	if len(m.Charts) == 0 {
		return nil
	}
	out := make([]views.ChartPreset, 0, len(m.Charts))
	for _, p := range m.Charts {
		chartType := strings.TrimSpace(p.Type)
		if chartType == "" {
			chartType = "bar"
		}
		types := append([]string{}, p.Types...)
		if len(types) == 0 {
			types = []string{"bar", "line", "area", "pie", "doughnut"}
		}
		measure := strings.TrimSpace(p.Measure)
		if measure == "" {
			if strings.TrimSpace(p.YField) != "" {
				measure = "sum"
			} else {
				measure = "count"
			}
		}
		out = append(out, views.ChartPreset{
			ID:          p.ID,
			Label:       p.Label,
			LabelKey:    p.LabelKey,
			Type:        chartType,
			Types:       types,
			XField:      p.XField,
			YField:      p.YField,
			SeriesField: p.SeriesField,
			Measure:     measure,
		})
	}
	return out
}

func modelListViewName(model string) string {
	return pascal(model) + "List"
}

func modelFormViewName(model string) string {
	return pascal(model) + "Form"
}

func fieldDefaultString(f appspec.FieldSpec) string {
	if f.Default == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(f.Default))
}

func fieldValidateFromSpec(v appspec.ValidateSpec) *views.FieldValidate {
	if v.MinLength == 0 && v.MaxLength == 0 && v.Pattern == "" && v.Min == nil && v.Max == nil {
		return nil
	}
	return &views.FieldValidate{
		MinLength: v.MinLength,
		MaxLength: v.MaxLength,
		Pattern:   v.Pattern,
		Min:       v.Min,
		Max:       v.Max,
	}
}

func buildListView(spec appspec.AppSpec, m appspec.ModelSpec) views.View {
	item := views.View{
		Name:          modelListViewName(m.Name),
		Model:         m.Name,
		Kind:          views.ListView,
		FilterPresets: filterPresetsFromModel(m),
		ChartPresets:  chartPresetsFromModel(m),
	}
	for _, f := range m.Fields {
		if f.CanonicalType() == appspec.TypeOne2Many {
			continue
		}

		item.Columns = append(item.Columns, views.Column{Key: f.Name, Label: pascal(f.Name)})
		item.Fields = append(item.Fields, views.Field{
			Key: f.Name, Label: pascal(f.Name), Type: f.CanonicalType(), Required: f.Required, Readonly: f.Readonly,
			Relation: f.Relation, Inverse: f.Inverse, Values: append([]string{}, f.Values...),
			Default: fieldDefaultString(f), Validate: fieldValidateFromSpec(f.Validate),
			EditableIn: append([]string{}, f.EditableIn...),
		})
	}

	if lf, ok := m.LifecycleField(); ok {
		item.LifecycleField = lf.Name
	}

	if !m.Virtual {
		item.Columns = append(item.Columns, views.Column{Key: "updatedAt", Label: "Updated", Width: "12rem"})
	}

	applyCQRSBindings(&item, spec, m.Name)
	return item
}

func buildFormView(spec appspec.AppSpec, m appspec.ModelSpec) views.View {
	item := views.View{
		Name:  modelFormViewName(m.Name),
		Model: m.Name,
		Kind:  views.FormView,
	}
	for _, f := range m.Fields {
		if f.CanonicalType() == appspec.TypeOne2Many || f.Computed() {
			continue
		}

		item.Fields = append(item.Fields, views.Field{
			Key: f.Name, Label: pascal(f.Name), Type: f.CanonicalType(), Required: f.Required, Readonly: f.Readonly,
			Relation: f.Relation, Inverse: f.Inverse, Values: append([]string{}, f.Values...),
			Default: fieldDefaultString(f), Validate: fieldValidateFromSpec(f.Validate),
			EditableIn: append([]string{}, f.EditableIn...),
		})
	}

	if lf, ok := m.LifecycleField(); ok {
		item.LifecycleField = lf.Name
	}

	applyCQRSBindings(&item, spec, m.Name)
	return item
}

func layoutNodeType(name string) *graphql.Object {
	node := graphql.NewObject(graphql.ObjectConfig{
		Name:   name,
		Fields: graphql.Fields{},
	})
	node.AddFieldConfig("direction", &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
		if p.Source.(views.LayoutNode).Direction == "" {
			return nil, nil
		}
		return p.Source.(views.LayoutNode).Direction, nil
	}})
	node.AddFieldConfig("component", &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
		if p.Source.(views.LayoutNode).Component == "" {
			return nil, nil
		}
		return p.Source.(views.LayoutNode).Component, nil
	}})
	node.AddFieldConfig("size", &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
		if p.Source.(views.LayoutNode).Size == "" {
			return nil, nil
		}
		return p.Source.(views.LayoutNode).Size, nil
	}})
	node.AddFieldConfig("span", &graphql.Field{Type: graphql.Int, Resolve: func(p graphql.ResolveParams) (any, error) {
		if p.Source.(views.LayoutNode).Span == 0 {
			return nil, nil
		}
		return p.Source.(views.LayoutNode).Span, nil
	}})
	node.AddFieldConfig("resizable", &graphql.Field{Type: graphql.Boolean, Resolve: func(p graphql.ResolveParams) (any, error) {
		if !p.Source.(views.LayoutNode).Resizable {
			return nil, nil
		}
		return true, nil
	}})
	node.AddFieldConfig("items", &graphql.Field{
		Type: graphql.NewList(graphql.NewNonNull(node)),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.LayoutNode).Items, nil
		},
	})
	return node
}

func emptyStringNil(value string) any {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return value
}

func newViewType(name string, host *module.Host) *graphql.Object {
	columnType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Column",
		Fields: graphql.Fields{
			"key":           &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":         &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"width":         &graphql.Field{Type: graphql.String},
			"minWidth":      &graphql.Field{Type: graphql.String},
			"maxWidth":      &graphql.Field{Type: graphql.String},
			"align":         &graphql.Field{Type: graphql.String},
			"hidden":        &graphql.Field{Type: graphql.Boolean},
			"visibleWhen":   &graphql.Field{Type: graphql.String},
			"widget":        &graphql.Field{Type: graphql.String},
			"autocomplete":  &graphql.Field{Type: graphql.Boolean},
			"candidateMode": &graphql.Field{Type: graphql.String},
			"autoCompleteFields": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
			},
			"span":  &graphql.Field{Type: graphql.Int},
			"order": &graphql.Field{Type: graphql.Int},
			"group": &graphql.Field{Type: graphql.String},
		},
	})
	fieldValidateType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "FieldValidate",
		Fields: graphql.Fields{
			"minLength": &graphql.Field{Type: graphql.Int},
			"maxLength": &graphql.Field{Type: graphql.Int},
			"pattern":   &graphql.Field{Type: graphql.String},
			"min":       &graphql.Field{Type: graphql.Int},
			"max":       &graphql.Field{Type: graphql.Int},
		},
	})
	fieldType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Field",
		Fields: graphql.Fields{
			"key":           &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":         &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"type":          &graphql.Field{Type: graphql.String},
			"required":      &graphql.Field{Type: graphql.Boolean},
			"readonly":      &graphql.Field{Type: graphql.Boolean},
			"editableIn":    &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"relation":      &graphql.Field{Type: graphql.String},
			"inverse":       &graphql.Field{Type: graphql.String},
			"values":        &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"default":       &graphql.Field{Type: graphql.String},
			"span":          &graphql.Field{Type: graphql.Int},
			"widget":        &graphql.Field{Type: graphql.String},
			"autocomplete":  &graphql.Field{Type: graphql.Boolean},
			"candidateMode": &graphql.Field{Type: graphql.String},
			"autoCompleteFields": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
			},
			"group":  &graphql.Field{Type: graphql.String},
			"order":  &graphql.Field{Type: graphql.Int},
			"width":  &graphql.Field{Type: graphql.String},
			"align":  &graphql.Field{Type: graphql.String},
			"hidden": &graphql.Field{Type: graphql.Boolean},
			"validate": &graphql.Field{
				Type: fieldValidateType,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					v := p.Source.(views.Field).Validate
					if v == nil {
						return nil, nil
					}
					out := map[string]any{}
					if v.MinLength > 0 {
						out["minLength"] = v.MinLength
					}
					if v.MaxLength > 0 {
						out["maxLength"] = v.MaxLength
					}
					if v.Pattern != "" {
						out["pattern"] = v.Pattern
					}
					if v.Min != nil {
						out["min"] = *v.Min
					}
					if v.Max != nil {
						out["max"] = *v.Max
					}
					return out, nil
				},
			},
		},
	})
	filterPresetType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "FilterPreset",
		Fields: graphql.Fields{
			"id":       &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":    &graphql.Field{Type: graphql.String},
			"labelKey": &graphql.Field{Type: graphql.String},
			"domain":   &graphql.Field{Type: graphql.String},
			"q":        &graphql.Field{Type: graphql.String},
			"searchIn": &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"groupBy":  &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
		},
	})
	chartPresetType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "ChartPreset",
		Fields: graphql.Fields{
			"id":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":       &graphql.Field{Type: graphql.String},
			"labelKey":    &graphql.Field{Type: graphql.String},
			"type":        &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"types":       &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"xField":      &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"yField":      &graphql.Field{Type: graphql.String},
			"seriesField": &graphql.Field{Type: graphql.String},
			"measure":     &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
		},
	})
	formItemType := newFormItemGraphQLType(name + "FormItem")
	relationGroupType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "RelationGroup",
		Fields: graphql.Fields{
			"id":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":       &graphql.Field{Type: graphql.String},
			"labelKey":    &graphql.Field{Type: graphql.String},
			"field":       &graphql.Field{Type: graphql.String},
			"kind":        &graphql.Field{Type: graphql.String},
			"targetApp":   &graphql.Field{Type: graphql.String},
			"targetModel": &graphql.Field{Type: graphql.String},
			"listQuery":   &graphql.Field{Type: graphql.String},
			"getQuery":    &graphql.Field{Type: graphql.String},
			"domain":      &graphql.Field{Type: graphql.String},
			"parentLink":  &graphql.Field{Type: graphql.String},
			"labelField":  &graphql.Field{Type: graphql.String},
			"itemForm":    &graphql.Field{Type: graphql.String},
			"itemList":    &graphql.Field{Type: graphql.String},
			"itemOpen":    &graphql.Field{Type: graphql.String},
			"openMode":    &graphql.Field{Type: graphql.String},
			"depth": &graphql.Field{
				Type: graphql.Int,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.RelationGroup).Depth, nil
				},
			},
			"defaultOpen": &graphql.Field{Type: graphql.Boolean},
		},
	})
	groupType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Group",
		Fields: graphql.Fields{
			"id":       &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":    &graphql.Field{Type: graphql.String},
			"labelKey": &graphql.Field{Type: graphql.String},
			"columns":  &graphql.Field{Type: graphql.Int},
			"order":    &graphql.Field{Type: graphql.Int},
			"layout": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					v := strings.TrimSpace(p.Source.(views.ViewGroup).Layout)
					if v == "" {
						return nil, nil
					}
					return v, nil
				},
			},
			"items": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(formItemType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					src := p.Source.(views.ViewGroup).Items
					if len(src) == 0 {
						return nil, nil
					}
					return src, nil
				},
			},
		},
	})
	mapLayerType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "MapLayer",
		Fields: graphql.Fields{
			"id":          &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"label":       &graphql.Field{Type: graphql.String},
			"labelKey":    &graphql.Field{Type: graphql.String},
			"model":       &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"query":       &graphql.Field{Type: graphql.String},
			"latField":    &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"lonField":    &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"labelField":  &graphql.Field{Type: graphql.String},
			"titleField":  &graphql.Field{Type: graphql.String},
			"popupFields": &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"color":       &graphql.Field{Type: graphql.String},
			"shape":       &graphql.Field{Type: graphql.String},
			"visible":     &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"domain":      &graphql.Field{Type: graphql.String},
		},
	})
	mapType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Map",
		Fields: graphql.Fields{
			"center":      &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.Float))},
			"zoom":        &graphql.Field{Type: graphql.Int},
			"height":      &graphql.Field{Type: graphql.String},
			"tileUrl":     &graphql.Field{Type: graphql.String},
			"attribution": &graphql.Field{Type: graphql.String},
			"layers":      &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(mapLayerType))},
		},
	})
	overviewStatType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "OverviewStat",
		Fields: graphql.Fields{
			"id": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.OverviewStat).ID), nil
			}},
			"label":     &graphql.Field{Type: graphql.String},
			"labelKey":  &graphql.Field{Type: graphql.String},
			"hint":      &graphql.Field{Type: graphql.String},
			"hintKey":   &graphql.Field{Type: graphql.String},
			"model":     &graphql.Field{Type: graphql.String},
			"query":     &graphql.Field{Type: graphql.String},
			"domain":    &graphql.Field{Type: graphql.String},
			"view":      &graphql.Field{Type: graphql.String},
			"href":      &graphql.Field{Type: graphql.String},
			"aggregate": &graphql.Field{Type: graphql.String},
			"field":     &graphql.Field{Type: graphql.String},
		},
	})
	overviewType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Overview",
		Fields: graphql.Fields{
			"kind": &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"model": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).Model), nil
			}},
			"query": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).Query), nil
			}},
			"chartId": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).ChartID), nil
			}},
			"xField": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).XField), nil
			}},
			"yField": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).YField), nil
			}},
			"seriesField": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).SeriesField), nil
			}},
			"measure": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).Measure), nil
			}},
			"type": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).Type), nil
			}},
			"types": &graphql.Field{Type: graphql.NewList(graphql.NewNonNull(graphql.String))},
			"height": &graphql.Field{Type: graphql.String, Resolve: func(p graphql.ResolveParams) (any, error) {
				return emptyStringNil(p.Source.(views.Overview).Height), nil
			}},
			"limit": &graphql.Field{Type: graphql.Int},
			"items": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(overviewStatType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					src := p.Source.(views.Overview).Items
					if len(src) == 0 {
						return nil, nil
					}
					return src, nil
				},
			},
			"map": &graphql.Field{
				Type: mapType,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m := p.Source.(views.Overview).Map
					if m == nil {
						return nil, nil
					}
					return *m, nil
				},
			},
		},
	})
	calendarType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Calendar",
		Fields: graphql.Fields{
			"startField":    &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"endField":      &graphql.Field{Type: graphql.String},
			"titleField":    &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"allDayField":   &graphql.Field{Type: graphql.String},
			"subtitleField": &graphql.Field{Type: graphql.String},
			"colorField":    &graphql.Field{Type: graphql.String},
		},
	})
	actionType := graphql.NewObject(graphql.ObjectConfig{
		Name: name + "Action",
		Fields: graphql.Fields{
			"id":         &graphql.Field{Type: graphql.String},
			"label":      &graphql.Field{Type: graphql.String},
			"labelKey":   &graphql.Field{Type: graphql.String},
			"command":    &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"canExecute": &graphql.Field{Type: graphql.NewNonNull(graphql.Boolean)},
			"domain":     &graphql.Field{Type: graphql.String},
			"variant":    &graphql.Field{Type: graphql.String},
			"args":       &graphql.Field{Type: graphql.String},
		},
	})
	return graphql.NewObject(graphql.ObjectConfig{
		Name: name,
		Fields: graphql.Fields{
			"name": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Name, nil
				},
			},
			"model": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Model, nil
				},
			},
			"kind": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return string(p.Source.(views.View).Kind), nil
				},
			},
			"label": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Label, nil
				},
			},
			"labelKey": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).LabelKey, nil
				},
			},
			"columns": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(columnType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Columns, nil
				},
			},
			"fields": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(fieldType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Fields, nil
				},
			},
			"filterPresets": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(filterPresetType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).FilterPresets, nil
				},
			},
			"chartPresets": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(chartPresetType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ChartPresets, nil
				},
			},
			"groups": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(groupType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Groups, nil
				},
			},
			"relationGroups": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(relationGroupType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					src := p.Source.(views.View).RelationGroups
					if len(src) == 0 {
						return nil, nil
					}
					return src, nil
				},
			},
			"defaultView": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).DefaultView, nil
				},
			},
			"views": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Views, nil
				},
			},
			"groupBy": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(graphql.String)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).GroupBy, nil
				},
			},
			"itemClick": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ItemClick, nil
				},
			},
			"itemForm": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ItemForm, nil
				},
			},
			"itemOpen": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ItemOpen, nil
				},
			},
			"parentLink": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ParentLink, nil
				},
			},
			"linesAddRow": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).LinesAddRow, nil
				},
			},
			"actions": &graphql.Field{
				Type: graphql.NewList(graphql.NewNonNull(actionType)),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					src := p.Source.(views.View).Actions
					if len(src) == 0 {
						return nil, nil
					}

					pr, err := sdkgql.RequirePrincipal(p)
					if err != nil {
						return nil, err
					}

					out := make([]map[string]any, len(src))
					for i, a := range src {
						args := ""
						if len(a.Args) > 0 {
							raw, err := json.Marshal(a.Args)
							if err != nil {
								return nil, err
							}

							args = string(raw)
						}

						allowed, err := actionCanExecute(host, p.Context, pr.OrgID, a.Resource)
						if err != nil {
							return nil, err
						}

						out[i] = map[string]any{
							"id": a.ID, "label": a.Label, "labelKey": a.LabelKey, "command": a.Command,
							"canExecute": allowed, "domain": a.Domain, "variant": a.Variant, "args": args,
						}
					}

					return out, nil
				},
			},
			"lifecycleField": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).LifecycleField, nil
				},
			},
			"map": &graphql.Field{
				Type:        mapType,
				Description: "Map component configuration (layers, center, zoom)",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					m := p.Source.(views.View).Map
					if m == nil {
						return nil, nil
					}
					return *m, nil
				},
			},
			"calendar": &graphql.Field{
				Type:        calendarType,
				Description: "Collection calendar view binding (start/end/title/allDay/subtitle/color fields)",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					c := p.Source.(views.View).Calendar
					if c == nil {
						return nil, nil
					}
					return *c, nil
				},
			},
			"overview": &graphql.Field{
				Type:        overviewType,
				Description: "Overview component configuration (stats, chart, recent, map widgets)",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					o := p.Source.(views.View).Overview
					if o == nil {
						return nil, nil
					}
					return *o, nil
				},
			},
			"layout": &graphql.Field{
				Type:        layoutNodeType(name + "Layout"),
				Description: "Nested regions for a screen: direction, component, size, span, items",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					node := p.Source.(views.View).Layout
					if node == nil {
						return nil, nil
					}
					return *node, nil
				},
			},
			"components": &graphql.Field{
				Type:        graphql.NewList(graphql.NewNonNull(graphql.String)),
				Description: "Component ids on a screen view; each is a catalog view named {screen}.{id}",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).Components, nil
				},
			},
			"listQuery": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).ListQuery, nil
				},
			},
			"getQuery": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).GetQuery, nil
				},
			},
			"createCommand": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).CreateCommand, nil
				},
			},
			"updateCommand": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).UpdateCommand, nil
				},
			},
			"deleteCommand": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(views.View).DeleteCommand, nil
				},
			},
		},
	})
}

func newFormItemGraphQLType(name string) *graphql.Object {
	t := graphql.NewObject(graphql.ObjectConfig{Name: name, Fields: graphql.Fields{}})
	t.AddFieldConfig("kind", &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Kind, nil
		},
	})
	t.AddFieldConfig("fieldKey", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).FieldKey, nil
		},
	})
	t.AddFieldConfig("label", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Label, nil
		},
	})
	t.AddFieldConfig("labelKey", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).LabelKey, nil
		},
	})
	t.AddFieldConfig("fullWidth", &graphql.Field{
		Type: graphql.Boolean,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).FullWidth, nil
		},
	})
	t.AddFieldConfig("html", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).HTML, nil
		},
	})
	t.AddFieldConfig("tag", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Tag, nil
		},
	})
	t.AddFieldConfig("class", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Class, nil
		},
	})
	t.AddFieldConfig("span", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			src := p.Source.(views.FormItem)
			if src.SpanTrack != "" {
				return src.SpanTrack, nil
			}
			if src.Span == 0 {
				return nil, nil
			}
			return fmt.Sprint(src.Span), nil
		},
	})
	t.AddFieldConfig("order", &graphql.Field{
		Type: graphql.Int,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			v := p.Source.(views.FormItem).Order
			if v == 0 {
				return nil, nil
			}
			return v, nil
		},
	})
	t.AddFieldConfig("columns", &graphql.Field{
		Type: graphql.Int,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			v := p.Source.(views.FormItem).Columns
			if v == 0 {
				return nil, nil
			}
			return v, nil
		},
	})
	t.AddFieldConfig("children", &graphql.Field{
		Type: graphql.NewList(graphql.NewNonNull(t)),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			src := p.Source.(views.FormItem).Children
			if len(src) == 0 {
				return nil, nil
			}
			return src, nil
		},
	})
	t.AddFieldConfig("component", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Component, nil
		},
	})
	t.AddFieldConfig("use", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).Use, nil
		},
	})
	t.AddFieldConfig("componentApp", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).ComponentApp, nil
		},
	})
	t.AddFieldConfig("componentView", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).ComponentView, nil
		},
	})
	t.AddFieldConfig("parentLink", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.FormItem).ParentLink, nil
		},
	})
	return t
}

func newMenuType(name string) *graphql.Object {
	menuType := graphql.NewObject(graphql.ObjectConfig{Name: name, Fields: graphql.Fields{}})
	menuType.AddFieldConfig("id", &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).ID, nil
		},
	})
	menuType.AddFieldConfig("label", &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).Label, nil
		},
	})
	menuType.AddFieldConfig("labelKey", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).LabelKey, nil
		},
	})
	menuType.AddFieldConfig("view", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).View, nil
		},
	})
	menuType.AddFieldConfig("model", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).Model, nil
		},
	})
	menuType.AddFieldConfig("route", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).Route, nil
		},
	})
	menuType.AddFieldConfig("component", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).Component, nil
		},
	})
	menuType.AddFieldConfig("sourceApp", &graphql.Field{
		Type: graphql.String,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).SourceApp, nil
		},
	})
	menuType.AddFieldConfig("children", &graphql.Field{
		Type: graphql.NewList(graphql.NewNonNull(menuType)),
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return p.Source.(views.Menu).Children, nil
		},
	})
	return menuType
}

func newViewSlotType(name string) *graphql.Object {
	return graphql.NewObject(graphql.ObjectConfig{
		Name: name,
		Fields: graphql.Fields{
			"slot": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).Slot, nil
				},
			},
			"component": &graphql.Field{
				Type: graphql.NewNonNull(graphql.String),
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).Component, nil
				},
			},
			"module": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).Module, nil
				},
			},
			"sourceApp": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).SourceApp, nil
				},
			},
			"id": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).ID, nil
				},
			},
			"labelKey": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).LabelKey, nil
				},
			},
			"label": &graphql.Field{
				Type: graphql.String,
				Resolve: func(p graphql.ResolveParams) (any, error) {
					return p.Source.(extension.ViewSlot).Label, nil
				},
			},
		},
	})
}
