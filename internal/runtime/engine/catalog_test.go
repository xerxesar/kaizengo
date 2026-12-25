package engine

import (
	"reflect"
	"testing"

	"kaizengo/internal/domain/appspec"

	"github.com/graphql-go/graphql"
)

func TestDescribeFieldEnrichesSpecEnumArgs(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{{
				Name: "coordSystem", Type: "enum", Required: true, Default: "32639",
				Values: []string{"32637", "32638", "32639"},
			}, {
				Name: "holeNumber", Type: "string", Required: true,
			}},
		}},
		Commands: []appspec.CommandSpec{{
			Name: "createBorehole", Create: "borehole",
		}},
	}
	op := Operation{
		App: "mines", Kind: KindCommand, Name: "createBorehole",
		Field: createName(spec, spec.Models[0]), Operation: "mutation",
	}
	field := &graphql.Field{
		Type: graphql.NewNonNull(graphql.String),
		Args: graphql.FieldConfigArgument{
			"coordSystem": &graphql.ArgumentConfig{Type: graphql.String},
			"holeNumber":  &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"status":      &graphql.ArgumentConfig{Type: graphql.NewEnum(graphql.EnumConfig{Name: "Status", Values: graphql.EnumValueConfigMap{"open": &graphql.EnumValueConfig{Value: "open"}}})},
			"input": &graphql.ArgumentConfig{
				Type: graphql.NewInputObject(graphql.InputObjectConfig{
					Name:        "TestInput",
					Description: "Test input object",
					Fields: graphql.InputObjectConfigFieldMap{
						"model":  &graphql.InputObjectFieldConfig{Type: graphql.NewNonNull(graphql.String), Description: "Model key"},
						"domain": &graphql.InputObjectFieldConfig{Type: graphql.String, Description: "Domain JSON"},
					},
				}),
				Description: "Input object arg",
			},
		},
	}
	describeField(&op, field, &spec)
	byName := map[string]OperationArg{}
	for _, a := range op.Args {
		byName[a.Name] = a
	}
	cs := byName["coordSystem"]
	if cs.Default != "32639" || !reflect.DeepEqual(cs.Values, []string{"32637", "32638", "32639"}) {
		t.Fatalf("coordSystem meta = %+v", cs)
	}
	if hn := byName["holeNumber"]; !hn.Required {
		t.Fatalf("holeNumber meta = %+v", hn)
	}
	if st := byName["status"]; !reflect.DeepEqual(st.Values, []string{"open"}) {
		t.Fatalf("GraphQL enum meta = %+v", st)
	}
	in := byName["input"]
	if len(in.InputFields) != 2 || in.InputFields[0].Name != "domain" || in.InputFields[0].Description != "Domain JSON" {
		t.Fatalf("input fields meta = %+v", in.InputFields)
	}
	if in.InputFields[1].Name != "model" || !in.InputFields[1].Required {
		t.Fatalf("required input field meta = %+v", in.InputFields[1])
	}
}

func TestSpecOperationsExposeModel(t *testing.T) {
	spec := appspec.AppSpec{
		Name:     "mines",
		Queries:  []appspec.QuerySpec{{Name: "boreholes", List: "borehole"}},
		Commands: []appspec.CommandSpec{{Name: "createBorehole", Create: "borehole"}},
	}
	ops := specOperations(spec)
	if len(ops) != 2 {
		t.Fatalf("ops = %#v", ops)
	}
	for _, op := range ops {
		if op.Model != "borehole" {
			t.Errorf("%s model = %q, want borehole", op.Name, op.Model)
		}
	}
	models := specOperations(appspec.AppSpec{
		Name:   "crm",
		Models: []appspec.ModelSpec{{Name: "lead", Fields: []appspec.FieldSpec{{Name: "title", Type: "string"}}}},
	})
	for _, op := range models {
		if op.Model != "lead" {
			t.Errorf("CRUD %s model = %q, want lead", op.Name, op.Model)
		}
	}
}

func TestListQueryArgsHaveDescriptions(t *testing.T) {
	args := listPageArgs()
	for _, name := range []string{"q", "searchIn", "domain", "groupBy", "orderBy", "page", "pageSize"} {
		if args[name] == nil || args[name].Description == "" {
			t.Errorf("list arg %q missing description", name)
		}
	}
}
