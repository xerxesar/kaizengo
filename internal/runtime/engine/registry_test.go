package engine

import (
	"testing"

	"kaizengo/internal/host/module"
	"kaizengo/internal/domain/appspec"

	"github.com/graphql-go/graphql"
)

func TestRegisterModelSurvivesPlatformRebuild(t *testing.T) {
	t.Cleanup(func() { clearRegisteredModels("fixture") })

	host := module.NewHost(nil, nil)
	spec := appspec.AppSpec{
		Name: "fixture",
		Models: []appspec.ModelSpec{{
			Name:    "item",
			Virtual: true,
			Fields:  []appspec.FieldSpec{{Name: "label", Type: "string"}},
		}},
		Queries: []appspec.QuerySpec{{Name: "items", List: "item"}},
	}
	obj := graphql.NewObject(graphql.ObjectConfig{Name: "FixtureItem", Fields: graphql.Fields{
		"id": &graphql.Field{Type: graphql.ID},
	}})
	mk := func() RegisteredModel {
		return RegisteredModel{
			Name:       "item",
			ObjectType: obj,
			List:       func(RequestContext) ([]any, error) { return nil, nil },
		}
	}
	if err := RegisterModel(host, spec, mk()); err != nil {
		t.Fatalf("first register: %v", err)
	}
	clearRegisteredModels("fixture")
	if err := RegisterModel(host, spec, mk()); err != nil {
		t.Fatalf("after clear: %v", err)
	}
}