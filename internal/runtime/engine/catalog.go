package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	sdkgql "kaizengo/internal/runtime/gql"

	"github.com/graphql-go/graphql"
)

// Operation is one callable GraphQL field, described for CLI/palette discovery.
type Operation struct {
	App          string
	Kind         string // query | command
	Name         string // spec name (CQRS) or listX/getX/createX/updateX/deleteX (model CRUD)
	Field        string // GraphQL root field
	Operation    string // query | mutation
	Resource     string
	Action       string
	Args         []OperationArg
	Returns      string
	ReturnFields []string
	Fields       []OperationField
	// LifecycleField and Lifecycle describe the model state machine used by
	// this operation, so agents can pick valid transition commands.
	LifecycleField string
	Lifecycle      []OperationLifecycleTransition
	// GroupableFields lists the model column fields accepted by groupBy and
	// orderBy for list-style operations, so agents do not guess field names.
	GroupableFields []string
	Dynamic         bool
	Description     string
	Model           string
}

// OperationField is one typed return field of an operation. Fields nests
// object-valued fields (e.g. recordHistory.changes) that cannot be selected
// with the flat CLI --fields list but are valid in raw GraphQL.
type OperationField struct {
	Name        string
	Type        string
	Required    bool
	Values      []string
	Relation    string
	Readonly    bool
	Computed    bool
	Default     string
	Description string
	Fields      []OperationField
}

// OperationLifecycleTransition is one allowed state change of a lifecycle field.
type OperationLifecycleTransition struct {
	From    []string
	To      []string
	Command string
	System  bool
}

// OperationArg is one GraphQL argument with its printed type (e.g. "String!"),
// plus metadata discovered from the live GraphQL schema and app spec so new
// apps/fields/enums are exposed to the CLI and AI assistant automatically.
type OperationArg struct {
	Name        string
	Type        string
	Required    bool
	Description string
	Values      []string
	Default     string
	InputFields []OperationInputField
	Min         *int
	Max         *int
	MinLength   int
	MaxLength   int
	Pattern     string
}

// OperationInputField describes one field of a GraphQL input object argument.
type OperationInputField struct {
	Name        string
	Type        string
	Required    bool
	Description string
	Values      []string
	Default     string
}

// Catalog lists callable operations of loaded engine apps (compiled-in and dynamic)
// that the caller in ctx may invoke. appFilter limits to one app when set.
func Catalog(ctx context.Context, host *module.Host, appFilter string) ([]Operation, error) {
	authz, _ := sdkgql.LookupAuthorizer(host, acl.ServiceName)
	pr, _ := auth.PrincipalFrom(ctx)
	dyn, _ := DomainsFromHost(host)

	var out []Operation
	claimed := map[string]bool{}
	for _, mf := range host.Loaded {
		a, ok := AppFromHost(host, mf.Name)
		if !ok {
			continue
		}
		spec := a.Spec()
		isDynamic := dyn != nil && dyn.IsDynamic(spec.Name)
		for _, op := range specOperations(spec) {
			field, ok := lookupField(host, op)
			if !ok {
				continue
			}
			claimed[op.Operation+":"+op.Field] = true
			if appFilter != "" && mf.Name != appFilter {
				continue
			}
			describeField(&op, field, &spec)
			op.Dynamic = isDynamic
			if authz != nil && pr != nil {
				allowed, err := authz.Can(ctx, acl.Check{OrgID: pr.OrgID, Resource: op.Resource, Action: op.Action})
				if err != nil || !allowed.Allowed {
					continue
				}
			}
			out = append(out, op)
		}
	}
	for _, op := range unclaimedOperations(host, claimed) {
		if appFilter == "" || op.App == appFilter {
			op.Dynamic = dyn != nil && dyn.IsDynamic(op.App)
			out = append(out, op)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].App != out[j].App {
			return out[i].App < out[j].App
		}
		if out[i].Kind != out[j].Kind {
			return out[i].Kind > out[j].Kind // queries before commands
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

// GraphQLApp is the catalog app for hand-registered root fields that no loaded
// app prefix claims (settings, search, view presets, platform meta, …).
// Unclaimed fields enforce access in their resolvers, so they are listed
// without a catalog ACL check.
const GraphQLApp = "graphql"

var hiddenRootFields = map[string]bool{
	"query:platformShellCommands": true,
	"mutation:platformShell":      true,
}

func unclaimedOperations(host *module.Host, claimed map[string]bool) []Operation {
	queries, mutations := host.GQL.FieldNames()
	prefixes := make([]string, 0, len(host.Loaded))
	for _, mf := range host.Loaded {
		prefixes = append(prefixes, mf.Name)
	}
	sort.Slice(prefixes, func(i, j int) bool { return len(prefixes[i]) > len(prefixes[j]) })
	owner := func(field string) (string, string) {
		for _, app := range prefixes {
			p := camel(app)
			if len(field) > len(p) && strings.HasPrefix(field, p) && field[len(p)] >= 'A' && field[len(p)] <= 'Z' {
				return app, strings.ToLower(field[len(p):len(p)+1]) + field[len(p)+1:]
			}
		}
		return GraphQLApp, field
	}
	var out []Operation
	add := func(kind, operation, field string, f *graphql.Field) {
		key := operation + ":" + field
		if claimed[key] || hiddenRootFields[key] {
			return
		}
		app, name := owner(field)
		op := Operation{App: app, Kind: kind, Name: name, Field: field, Operation: operation}
		describeField(&op, f, nil)
		out = append(out, op)
	}
	for _, name := range queries {
		if f, ok := host.GQL.QueryField(name); ok {
			add(KindQuery, "query", name, f)
		}
	}
	for _, name := range mutations {
		if f, ok := host.GQL.MutationField(name); ok {
			add(KindCommand, "mutation", name, f)
		}
	}
	return out
}

func specOperations(spec appspec.AppSpec) []Operation {
	var ops []Operation
	if spec.HasCQRS() {
		for _, q := range spec.Queries {
			field := cqrsFieldName(spec.Name, q.Name)
			model := strings.TrimSpace(q.List)
			if model == "" {
				model = strings.TrimSpace(q.Get)
			}
			ops = append(ops, Operation{
				App: spec.Name, Kind: KindQuery, Name: q.Name, Field: field, Operation: "query",
				Resource: acl.QueryResource(spec.Name, field), Action: acl.ActRead, Model: model,
			})
		}
		for _, c := range spec.Commands {
			field := cqrsFieldName(spec.Name, c.Name)
			model := strings.TrimSpace(c.Create)
			if model == "" {
				model = strings.TrimSpace(c.Update)
			}
			if model == "" {
				model = strings.TrimSpace(c.Delete)
			}
			ops = append(ops, Operation{
				App: spec.Name, Kind: KindCommand, Name: c.Name, Field: field, Operation: "mutation",
				Resource: acl.CommandResource(spec.Name, field), Action: acl.ActExecute, Model: model,
			})
		}
		return ops
	}
	for _, m := range spec.Models {
		if m.Virtual {
			continue
		}
		res := modelResource(spec.Name, m.Name)
		model := pascal(m.Name)
		ops = append(ops,
			Operation{App: spec.Name, Kind: KindQuery, Name: "list" + model, Field: listName(spec, m), Operation: "query", Resource: res, Action: acl.ActRead, Model: m.Name},
			Operation{App: spec.Name, Kind: KindQuery, Name: "get" + model, Field: getName(spec, m), Operation: "query", Resource: res, Action: acl.ActRead, Model: m.Name},
		)
		if m.Internal {
			continue
		}
		ops = append(ops,
			Operation{App: spec.Name, Kind: KindCommand, Name: "create" + model, Field: createName(spec, m), Operation: "mutation", Resource: res, Action: acl.ActCreate, Model: m.Name},
			Operation{App: spec.Name, Kind: KindCommand, Name: "update" + model, Field: updateName(spec, m), Operation: "mutation", Resource: res, Action: acl.ActUpdate, Model: m.Name},
			Operation{App: spec.Name, Kind: KindCommand, Name: "delete" + model, Field: deleteName(spec, m), Operation: "mutation", Resource: res, Action: acl.ActDelete, Model: m.Name},
		)
	}
	return ops
}

func lookupField(host *module.Host, op Operation) (*graphql.Field, bool) {
	if op.Operation == "mutation" {
		return host.GQL.MutationField(op.Field)
	}
	return host.GQL.QueryField(op.Field)
}

func describeField(op *Operation, f *graphql.Field, spec *appspec.AppSpec) {
	if op.Model == "" && spec != nil && f.Type != nil {
		op.Model = modelNameForReturnType(*spec, f.Type)
	}
	names := make([]string, 0, len(f.Args))
	for name := range f.Args {
		names = append(names, name)
	}
	sort.Strings(names)
	for _, name := range names {
		cfg := f.Args[name]
		t := cfg.Type
		_, required := t.(*graphql.NonNull)
		arg := OperationArg{
			Name:        name,
			Type:        t.String(),
			Required:    required,
			Description: cfg.Description,
			Values:      enumArgValues(t),
			Default:     defaultValueString(cfg.DefaultValue),
			InputFields: inputFieldsOf(t),
		}
		applySpecArgMeta(spec, *op, &arg)
		op.Args = append(op.Args, arg)
	}
	if f.Type != nil {
		op.Returns = f.Type.String()
		op.ReturnFields = leafFieldNames(f.Type)
		op.Fields = outputFields(f.Type, spec, *op, 0)
	}
	op.Description = f.Description
	applySpecLifecycleMeta(spec, op)
	applySpecListMeta(spec, op)
}

func applySpecListMeta(spec *appspec.AppSpec, op *Operation) {
	if spec == nil || op.Model == "" {
		return
	}
	acceptsGrouping := false
	for _, arg := range op.Args {
		if arg.Name == "groupBy" || arg.Name == "orderBy" {
			acceptsGrouping = true
			break
		}
	}
	if !acceptsGrouping {
		return
	}
	model, ok := modelByName(*spec, op.Model)
	if !ok {
		return
	}
	op.GroupableFields = GroupableFieldNames(model)
}

// outputFields builds typed return-field metadata. Model fields carry enum
// values, relations, readonly/computed flags and defaults from the app spec;
// non-model root fields fall back to the live GraphQL schema types.
func outputFields(t graphql.Output, spec *appspec.AppSpec, op Operation, depth int) []OperationField {
	obj, ok := unwrapType(t).(*graphql.Object)
	if !ok {
		return nil
	}
	var model appspec.ModelSpec
	hasModel := false
	if spec != nil && op.Model != "" {
		model, hasModel = modelByName(*spec, op.Model)
	}
	defs := obj.Fields()
	names := make([]string, 0, len(defs))
	for name := range defs {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool { return fieldOrder(names[i]) < fieldOrder(names[j]) })

	out := make([]OperationField, 0, len(names))
	for _, name := range names {
		def := defs[name]
		base := unwrapType(def.Type)
		switch base.(type) {
		case *graphql.Scalar, *graphql.Enum:
			field := OperationField{
				Name:        name,
				Type:        def.Type.String(),
				Required:    isNonNull(def.Type),
				Values:      enumArgValues(def.Type),
				Description: def.Description,
			}
			if hasModel {
				if ff, ok := modelFieldByName(model, name); ok {
					enrichOperationField(&field, spec, ff)
				}
			}
			out = append(out, field)
		case *graphql.Object:
			if depth >= 2 {
				continue
			}
			nested := outputFields(base, nil, Operation{}, depth+1)
			if len(nested) == 0 {
				continue
			}
			out = append(out, OperationField{
				Name:        name,
				Type:        def.Type.String(),
				Required:    isNonNull(def.Type),
				Description: def.Description,
				Fields:      nested,
			})
		}
	}
	return out
}

func enrichOperationField(field *OperationField, spec *appspec.AppSpec, ff appspec.FieldSpec) {
	if len(field.Values) == 0 && ff.IsEnum() {
		field.Values = append([]string(nil), ff.Values...)
	}
	if ff.Required {
		field.Required = true
	}
	if ff.Readonly {
		field.Readonly = true
	}
	if ff.Compute != "" || ff.Related != "" {
		field.Computed = true
	}
	if ff.Default != nil {
		field.Default = defaultValueString(ff.Default)
	}
	if ff.IsRelation() && spec != nil {
		if ref, ok := ff.ResolveRelation(spec.Name); ok {
			field.Relation = ref.App + "." + ref.Model
		}
	}
}

func modelNameForReturnType(spec appspec.AppSpec, t graphql.Output) string {
	obj, ok := unwrapType(t).(*graphql.Object)
	if !ok || obj == nil {
		return ""
	}
	for _, model := range spec.Models {
		if typeName(spec, model) == obj.Name() {
			return model.Name
		}
	}
	return ""
}

func applySpecLifecycleMeta(spec *appspec.AppSpec, op *Operation) {
	if spec == nil || op.Model == "" {
		return
	}
	model, ok := modelByName(*spec, op.Model)
	if !ok {
		return
	}
	lf, ok := model.LifecycleField()
	if !ok || lf.Lifecycle == nil || len(lf.Lifecycle.Transitions) == 0 {
		return
	}
	op.LifecycleField = lf.Name
	op.Lifecycle = make([]OperationLifecycleTransition, 0, len(lf.Lifecycle.Transitions))
	for _, t := range lf.Lifecycle.Transitions {
		op.Lifecycle = append(op.Lifecycle, OperationLifecycleTransition{
			From:    append([]string(nil), t.From...),
			To:      append([]string(nil), t.To...),
			Command: t.Command,
			System:  t.System,
		})
	}
}

func modelFieldByName(model appspec.ModelSpec, name string) (appspec.FieldSpec, bool) {
	for _, f := range model.Fields {
		if f.Name == name {
			return f, true
		}
	}
	return appspec.FieldSpec{}, false
}

func isNonNull(t graphql.Type) bool {
	_, ok := t.(*graphql.NonNull)
	return ok
}

// applySpecArgMeta enriches GraphQL arg metadata with appspec constraints.
// Model enum fields are exposed as GraphQL String args, so their allowed values
// and defaults are not visible in the GraphQL type itself; custom command/query
// args work the same way. This keeps new apps and runtime-added fields automatic.
func applySpecArgMeta(spec *appspec.AppSpec, op Operation, arg *OperationArg) {
	if spec == nil {
		return
	}
	f, ok := specArgField(*spec, op, arg.Name)
	if !ok {
		return
	}
	if len(arg.Values) == 0 && len(f.Values) > 0 {
		arg.Values = append([]string(nil), f.Values...)
	}
	if arg.Default == "" && f.Default != nil {
		arg.Default = defaultValueString(f.Default)
	}
	if f.Validate.Min != nil {
		min := *f.Validate.Min
		arg.Min = &min
	}
	if f.Validate.Max != nil {
		max := *f.Validate.Max
		arg.Max = &max
	}
	if f.Validate.MinLength > 0 {
		arg.MinLength = f.Validate.MinLength
	}
	if f.Validate.MaxLength > 0 {
		arg.MaxLength = f.Validate.MaxLength
	}
	if f.Validate.Pattern != "" {
		arg.Pattern = f.Validate.Pattern
	}
}

func specArgField(spec appspec.AppSpec, op Operation, argName string) (appspec.FieldSpec, bool) {
	switch op.Kind {
	case KindCommand:
		if c, ok := commandByName(spec, op.Name); ok {
			if f, ok := fieldSpecByName(c.Args, argName); ok {
				return f, true
			}
			if c.Create != "" {
				if m, ok := modelByName(spec, c.Create); ok {
					if f, ok := fieldByName(m, argName); ok {
						return f, true
					}
				}
			}
			if c.Update != "" && len(c.Args) == 0 {
				if m, ok := modelByName(spec, c.Update); ok {
					if f, ok := fieldByName(m, argName); ok {
						return f, true
					}
				}
			}
			return appspec.FieldSpec{}, false
		}
		// Implicit model CRUD commands for specs without CQRS declarations.
		for _, m := range spec.Models {
			if op.Field == createName(spec, m) || op.Field == updateName(spec, m) {
				if f, ok := fieldByName(m, argName); ok {
					return f, true
				}
			}
		}
	case KindQuery:
		for _, q := range spec.Queries {
			if q.Name != op.Name {
				continue
			}
			if f, ok := fieldSpecByName(q.Args, argName); ok {
				return f, true
			}
			return appspec.FieldSpec{}, false
		}
	}
	return appspec.FieldSpec{}, false
}

func fieldSpecByName(fields []appspec.FieldSpec, name string) (appspec.FieldSpec, bool) {
	for _, f := range fields {
		if f.Name == name {
			return f, true
		}
	}
	return appspec.FieldSpec{}, false
}

func enumArgValues(t graphql.Type) []string {
	e, ok := unwrapType(t).(*graphql.Enum)
	if !ok {
		return nil
	}
	vals := e.Values()
	out := make([]string, 0, len(vals))
	for _, v := range vals {
		out = append(out, v.Name)
	}
	sort.Strings(out)
	return out
}

// inputFieldsOf describes input-object arguments (e.g. saveListViewPreset
// input: SaveListViewPresetInput) so the CLI and AI can discover their JSON
// shape from the live schema without app-specific prompt text.
func inputFieldsOf(t graphql.Type) []OperationInputField {
	obj, ok := unwrapType(t).(*graphql.InputObject)
	if !ok {
		return nil
	}
	fields := obj.Fields()
	names := make([]string, 0, len(fields))
	for name := range fields {
		names = append(names, name)
	}
	sort.Strings(names)
	out := make([]OperationInputField, 0, len(names))
	for _, name := range names {
		f := fields[name]
		_, required := f.Type.(*graphql.NonNull)
		out = append(out, OperationInputField{
			Name:        name,
			Type:        f.Type.String(),
			Required:    required,
			Description: f.Description(),
			Values:      enumArgValues(f.Type),
			Default:     defaultValueString(f.DefaultValue),
		})
	}
	return out
}

func defaultValueString(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	if b, err := json.Marshal(v); err == nil {
		return string(b)
	}
	return fmt.Sprint(v)
}

// leafFieldNames returns scalar/enum fields of an object return type (the
// default selection set a CLI client can request without nesting).
func leafFieldNames(t graphql.Output) []string {
	obj, ok := unwrapType(t).(*graphql.Object)
	if !ok {
		return nil
	}
	var out []string
	for name, def := range obj.Fields() {
		switch unwrapType(def.Type).(type) {
		case *graphql.Scalar, *graphql.Enum:
			out = append(out, name)
		}
	}
	if len(out) == 0 {
		return []string{"__typename"}
	}
	sort.Slice(out, func(i, j int) bool { return fieldOrder(out[i]) < fieldOrder(out[j]) })
	return out
}

func unwrapType(t graphql.Type) graphql.Type {
	for {
		switch typed := t.(type) {
		case *graphql.NonNull:
			t = typed.OfType
		case *graphql.List:
			t = typed.OfType
		default:
			return t
		}
	}
}

// fieldOrder puts id first and audit columns last so CLI tables read naturally.
func fieldOrder(name string) string {
	switch name {
	case "id":
		return "0"
	case "orgId", "authorId", "deleted", "createdAt", "updatedAt":
		return "2" + name
	default:
		return "1" + strings.ToLower(name)
	}
}
