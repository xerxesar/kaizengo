package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"

	"github.com/graphql-go/graphql"
)

func TestRegisterModelSurvivesPlatformRebuild(t *testing.T) {
	host := module.NewHost(nil, nil)
	t.Cleanup(func() { clearRegisteredModels(host, "fixture") })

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
	clearRegisteredModels(host, "fixture")
	if err := RegisterModel(host, spec, mk()); err != nil {
		t.Fatalf("after clear: %v", err)
	}
}

func TestRegisteredModelsStayOnTheirHost(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "fixture",
		Models: []appspec.ModelSpec{{
			Name:    "item",
			Virtual: true,
			Fields:  []appspec.FieldSpec{{Name: "label", Type: "string"}},
		}},
		Queries: []appspec.QuerySpec{{Name: "items", List: "item"}},
	}
	obj := graphql.NewObject(graphql.ObjectConfig{Name: "FixtureItemHost", Fields: graphql.Fields{
		"id": &graphql.Field{Type: graphql.ID},
	}})
	mk := func(id string) RegisteredModel {
		return RegisteredModel{
			Name:       "item",
			ObjectType: obj,
			List: func(RequestContext) ([]any, error) {
				return []any{Record{"id": id}}, nil
			},
		}
	}
	a := module.NewHost(nil, nil)
	b := module.NewHost(nil, nil)
	if err := RegisterModel(a, spec, mk("a")); err != nil {
		t.Fatal(err)
	}
	if err := RegisterModel(b, spec, mk("b")); err != nil {
		t.Fatal(err)
	}
	assertListID := func(host *module.Host, want string) {
		t.Helper()
		rm, ok := registeredModelByName(host, "fixture", "item")
		if !ok || rm.List == nil {
			t.Fatalf("missing model on host, want %s", want)
		}
		list, err := rm.List(RequestContext{})
		if err != nil || len(list) != 1 {
			t.Fatalf("list %s: %v %+v", want, err, list)
		}
		rec := anyToRecord(list[0])
		if rec == nil || rec["id"] != want {
			t.Fatalf("id = %v, want %s", rec, want)
		}
	}
	assertListID(a, "a")
	assertListID(b, "b")
	clearRegisteredModels(a, "fixture")
	if _, ok := registeredModelByName(a, "fixture", "item"); ok {
		t.Fatal("cleared host still has the model")
	}
	assertListID(b, "b")
}
