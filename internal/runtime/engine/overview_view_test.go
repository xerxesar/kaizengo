package engine

import (
	"encoding/json"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"

	"github.com/graphql-go/graphql"
)

func TestViewCatalogPublishesOverviewComponents(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{
				{Name: "state", Type: "enum", Values: []string{"draft", "completed"}},
				{Name: "latitude", Type: "number"},
				{Name: "longitude", Type: "number"},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "MinesOverview",
			Components: []appspec.ViewComponentSpec{
				{
					ID:       "stats",
					Kind:     "overview",
					LabelKey: "mines.overview.stats",
					Overview: &appspec.OverviewSpec{
						Kind: "stats",
						Items: []appspec.OverviewStatSpec{{
							LabelKey: "mines.overview.stat.boreholes",
							Model:    "borehole",
							View:     "BoreholeList",
							Domain:   []any{[]any{"state", "=", "completed"}},
						}},
					},
				},
				{
					ID:       "chart",
					Kind:     "overview",
					LabelKey: "mines.overview.boreholes_by_state",
					Overview: &appspec.OverviewSpec{
						Kind:    "chart",
						Model:   "borehole",
						XField:  "state",
						Type:    "doughnut",
						Measure: "count",
					},
				},
				{
					ID:       "recent",
					Kind:     "overview",
					LabelKey: "mines.overview.recent_samples",
					ItemForm: "BoreholeForm",
					ItemOpen: "dialog",
					Overview: &appspec.OverviewSpec{
						Kind:  "recent",
						Model: "borehole",
						Limit: 6,
					},
				},
				{
					ID:       "map",
					Kind:     "overview",
					LabelKey: "mines.overview.map",
					Overview: &appspec.OverviewSpec{
						Kind: "map",
						Map: &appspec.MapSpec{
							Height: "20rem",
							Layers: []appspec.MapLayerSpec{{
								ID:       "boreholes",
								Label:    "Boreholes",
								Model:    "borehole",
								LatField: "latitude",
								LonField: "longitude",
							}},
						},
					},
				},
			},
		}},
	}

	catalog := appendDeclaredViews(spec, nil)
	byName := map[string]views.View{}
	for _, view := range catalog {
		byName[view.Name] = view
	}

	stats := byName["MinesOverview.stats"]
	if stats.Kind != views.OverviewView || stats.Overview == nil || stats.Overview.Kind != "stats" {
		t.Fatalf("stats view = %+v", stats)
	}
	if len(stats.Overview.Items) != 1 || stats.Overview.Items[0].Domain == "" {
		t.Fatalf("stats overview = %+v", stats.Overview)
	}

	chart := byName["MinesOverview.chart"]
	if chart.Kind != views.OverviewView || chart.Overview == nil || chart.Overview.XField != "state" {
		t.Fatalf("chart view = %+v", chart)
	}

	recent := byName["MinesOverview.recent"]
	if recent.Kind != views.OverviewView || recent.Overview == nil || recent.Overview.Limit != 6 {
		t.Fatalf("recent view = %+v", recent)
	}
	if recent.ItemForm != "BoreholeForm" || recent.ItemOpen != "dialog" {
		t.Fatalf("recent item target = %+v", recent)
	}

	mapView := byName["MinesOverview.map"]
	if mapView.Kind != views.OverviewView || mapView.Overview == nil || mapView.Overview.Map == nil {
		t.Fatalf("map view = %+v", mapView)
	}
	if len(mapView.Overview.Map.Layers) != 1 || !mapView.Overview.Map.Layers[0].Visible {
		t.Fatalf("map overview = %+v", mapView.Overview.Map)
	}
}

func TestGraphQLViewTypeExposesOverview(t *testing.T) {
	viewType := newViewType("DemoView", nil)
	schema, err := graphql.NewSchema(graphql.SchemaConfig{
		Query: graphql.NewObject(graphql.ObjectConfig{
			Name: "Query",
			Fields: graphql.Fields{
				"view": &graphql.Field{Type: viewType},
			},
		}),
	})
	if err != nil {
		t.Fatal(err)
	}

	result := graphql.Do(graphql.Params{
		Schema: schema,
		RequestString: `{
			view {
				kind
				overview {
					kind
					xField
					items { label view aggregate field }
					map { height layers { id model latField lonField } }
				}
			}
		}`,
		RootObject: map[string]any{
			"view": views.View{
				Name: "MinesOverview.overview_chart",
				Kind: views.OverviewView,
				Overview: &views.Overview{
					Kind:   "chart",
					XField: "state",
					Items: []views.OverviewStat{{
						Label:     "Boreholes",
						View:      "BoreholeList",
						Aggregate: "count",
					}},
					Map: &views.Map{
						Height: "20rem",
						Layers: []views.MapLayer{{
							ID:       "boreholes",
							Model:    "borehole",
							LatField: "latitude",
							LonField: "longitude",
						}},
					},
				},
			},
		},
	})
	if len(result.Errors) > 0 {
		t.Fatalf("graphql errors: %+v", result.Errors)
	}

	encoded, err := json.Marshal(result.Data)
	if err != nil {
		t.Fatal(err)
	}

	body := string(encoded)
	for _, want := range []string{
		`"kind":"chart"`,
		`"xField":"state"`,
		`"label":"Boreholes"`,
		`"view":"BoreholeList"`,
		`"height":"20rem"`,
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("response %s missing %s", body, want)
		}
	}
}
