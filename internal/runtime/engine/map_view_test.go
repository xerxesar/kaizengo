package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func TestViewCatalogPublishesCollectionMapConfig(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{
				{Name: "latitude", Type: "number"},
				{Name: "longitude", Type: "number"},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "BoreholeList",
			Components: []appspec.ViewComponentSpec{{
				ID:          "list",
				Kind:        "collection",
				Model:       "borehole",
				DefaultView: "table",
				Views:       []string{"table", "map"},
				Map: &appspec.MapSpec{
					Layers: []appspec.MapLayerSpec{{
						ID:       "boreholes",
						Model:    "borehole",
						LatField: "latitude",
						LonField: "longitude",
					}},
				},
			}},
		}},
	}

	catalog := appendDeclaredViews(spec, nil)
	var listView views.View

	for _, view := range catalog {
		if view.Name == "BoreholeList.list" {
			listView = view
			break
		}
	}

	if listView.Kind != views.ListView || listView.Map == nil || len(listView.Map.Layers) != 1 {
		t.Fatalf("list view map config = %+v", listView)
	}
}

func TestViewCatalogPublishesMapComponent(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{
				{Name: "latitude", Type: "number"},
				{Name: "longitude", Type: "number"},
			},
		}},
		Views: []appspec.ViewSpec{{
			Name: "MinesMap",
			Components: []appspec.ViewComponentSpec{{
				ID:       "map",
				Kind:     "map",
				LabelKey: "mines.map.title",
				ItemForm: "BoreholeForm",
				ItemOpen: "dialog",
				Map: &appspec.MapSpec{
					Height: "20rem",
					Layers: []appspec.MapLayerSpec{{
						ID:       "boreholes",
						LabelKey: "mines.map.layer.boreholes",
						Model:    "borehole",
						LatField: "latitude",
						LonField: "longitude",
						Domain:   []any{[]any{"latitude", ">", 0}},
						Color:    "#2563eb",
					}},
				},
			}},
		}},
	}

	catalog := appendDeclaredViews(spec, nil)
	var mapView views.View

	for _, view := range catalog {
		if view.Name == "MinesMap.map" {
			mapView = view
			break
		}
	}

	if mapView.Kind != views.MapView {
		t.Fatalf("map view = %+v", mapView)
	}

	if mapView.Map == nil || len(mapView.Map.Layers) != 1 {
		t.Fatalf("map config = %+v", mapView.Map)
	}

	layer := mapView.Map.Layers[0]

	if layer.ID != "boreholes" || layer.Model != "borehole" || layer.LatField != "latitude" {
		t.Fatalf("map layer = %+v", layer)
	}

	if !layer.Visible {
		t.Fatalf("map layer should default visible: %+v", layer)
	}

	if layer.Domain == "" {
		t.Fatalf("map layer domain was not encoded: %+v", layer)
	}
}
