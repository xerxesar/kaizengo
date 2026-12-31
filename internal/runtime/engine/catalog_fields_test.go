package engine

import (
	"encoding/json"
	"testing"

	"kaizengo/internal/domain/appspec"

	"github.com/graphql-go/graphql"
)

func TestOutputFieldsIncludeEnumRelationComputedAndLifecycle(t *testing.T) {
	lifecycle := &appspec.LifecycleSpec{Transitions: []appspec.TransitionSpec{
		{From: []string{"draft"}, To: []string{"done"}, Command: "finishItem"},
	}}
	spec := appspec.AppSpec{
		Name: "demo",
		Models: []appspec.ModelSpec{{
			Name: "item",
			Fields: []appspec.FieldSpec{
				{Name: "status", Type: "enum", Required: true, Values: []string{"draft", "done"}, Lifecycle: lifecycle},
				{Name: "parentId", Type: "many2one", Relation: "demo.item"},
				{Name: "score", Type: "int"},
			},
		}},
	}
	obj := graphql.NewObject(graphql.ObjectConfig{
		Name: "DemoItemRecord",
		Fields: graphql.Fields{
			"id":       &graphql.Field{Type: graphql.NewNonNull(graphql.ID)},
			"status":   &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"parentId": &graphql.Field{Type: graphql.ID},
			"score":    &graphql.Field{Type: graphql.Int},
			"nested": &graphql.Field{Type: graphql.NewObject(graphql.ObjectConfig{
				Name: "DemoNested", Fields: graphql.Fields{
					"field": &graphql.Field{Type: graphql.String},
				},
			})},
		},
	})
	op := Operation{App: "demo", Model: "item", ReturnFields: []string{"id", "status", "parentId", "score"}}
	op.Fields = outputFields(obj, &spec, op, 0)
	applySpecLifecycleMeta(&spec, &op)

	byName := map[string]OperationField{}
	for _, f := range op.Fields {
		byName[f.Name] = f
	}
	status := byName["status"]
	if status.Type != "String!" || !status.Required || len(status.Values) != 2 {
		t.Fatalf("status metadata = %#v", status)
	}
	parent := byName["parentId"]
	if parent.Relation != "demo.item" {
		t.Fatalf("parent relation metadata = %#v", parent)
	}
	if nested := byName["nested"]; len(nested.Fields) != 1 || nested.Fields[0].Name != "field" {
		t.Fatalf("nested field metadata = %#v", nested)
	}
	if op.LifecycleField != "status" || len(op.Lifecycle) != 1 || op.Lifecycle[0].Command != "finishItem" {
		t.Fatalf("lifecycle metadata = field %q transitions %#v", op.LifecycleField, op.Lifecycle)
	}

	raw, err := json.Marshal(operationMap(op))
	if err != nil {
		t.Fatal(err)
	}
	var mapped map[string]any
	if err := json.Unmarshal(raw, &mapped); err != nil {
		t.Fatal(err)
	}
	fields, _ := mapped["fields"].([]any)
	if len(fields) != 5 || mapped["lifecycleField"] != "status" {
		t.Fatalf("operationMap fields = %#v lifecycle = %v", fields, mapped["lifecycleField"])
	}
}

func TestPlatformCatalogSchemaSupportsTypedFields(t *testing.T) {
	op := Operation{
		App: "demo", Kind: KindQuery, Name: "items", Field: "demoItems", Operation: "query",
		Returns: "[DemoItem!]!", ReturnFields: []string{"id", "status"},
		Fields: []OperationField{
			{Name: "id", Type: "ID!", Required: true},
			{Name: "status", Type: "String", Values: []string{"open", "closed"}, Relation: "demo.item", Readonly: true, Computed: true},
		},
		LifecycleField: "status",
		Lifecycle:      []OperationLifecycleTransition{{From: []string{"open"}, To: []string{"closed"}, Command: "closeItem"}},
	}
	opType := platformOperationType()
	schema, err := graphql.NewSchema(graphql.SchemaConfig{
		Query: graphql.NewObject(graphql.ObjectConfig{
			Name: "Query",
			Fields: graphql.Fields{
				"platformCatalog": &graphql.Field{
					Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(opType))),
					Resolve: func(graphql.ResolveParams) (any, error) {
						return []any{operationMap(op)}, nil
					},
				},
			},
		}),
	})
	if err != nil {
		t.Fatal(err)
	}
	res := graphql.Do(graphql.Params{
		Schema: schema,
		RequestString: `{ platformCatalog { app fields { name type required values relation readonly computed fields { name } }
			lifecycleField lifecycle { from to command system } } }`,
	})
	if len(res.Errors) > 0 {
		t.Fatalf("schema query errors: %v", res.Errors)
	}
	data, _ := res.Data.(map[string]any)
	rows, _ := data["platformCatalog"].([]any)
	if len(rows) != 1 {
		t.Fatalf("catalog rows = %#v", data)
	}
	row, _ := rows[0].(map[string]any)
	fields, _ := row["fields"].([]any)
	if len(fields) != 2 {
		t.Fatalf("fields = %#v", fields)
	}
	status, _ := fields[1].(map[string]any)
	if status["relation"] != "demo.item" || status["readonly"] != true || status["computed"] != true {
		t.Fatalf("status field = %#v", status)
	}
	lifecycle, _ := row["lifecycle"].([]any)
	if len(lifecycle) != 1 {
		t.Fatalf("lifecycle = %#v", row["lifecycle"])
	}
}
