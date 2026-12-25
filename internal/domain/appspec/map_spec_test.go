package appspec

import (
	"reflect"
	"strings"
	"testing"
)

const validMapSpecYAML = `
name: demo
title: Demo
summary: Demo app
models:
  - name: borehole
    fields:
      - name: holeNumber
        type: string
      - name: latitude
        type: number
      - name: longitude
        type: number
pages:
  - name: DemoMap
    view:
      col:
        - component: map
pageComponents:
  - id: map
    kind: map
    labelKey: demo.map.title
    map:
      zoom: 5
      layers:
        - id: boreholes
          labelKey: demo.map.layer.boreholes
          model: borehole
          latField: latitude
          lonField: longitude
          labelField: holeNumber
          popupFields: [holeNumber]
          color: "#2563eb"
menus:
  - id: map
    labelKey: demo.menu.map
    view: DemoMap
`

func TestParseMapComponent(t *testing.T) {
	spec, err := Parse([]byte(validMapSpecYAML))
	if err != nil {
		t.Fatal(err)
	}

	if len(spec.Views) != 1 || len(spec.Views[0].Components) != 1 {
		t.Fatalf("views = %+v", spec.Views)
	}

	comp := spec.Views[0].Components[0]

	if comp.Kind != "map" || comp.Map == nil || len(comp.Map.Layers) != 1 {
		t.Fatalf("map component = %+v", comp)
	}

	layer := comp.Map.Layers[0]

	if layer.ID != "boreholes" || layer.Model != "borehole" || layer.LatField != "latitude" {
		t.Fatalf("map layer = %+v", layer)
	}
}

func TestMarshalDomainPreservesMapLayers(t *testing.T) {
	spec, err := Parse([]byte(validMapSpecYAML))
	if err != nil {
		t.Fatal(err)
	}

	doc, err := MarshalDomain(spec)
	if err != nil {
		t.Fatal(err)
	}

	roundTrip, err := Parse(doc)
	if err != nil {
		t.Fatalf("parse marshaled domain: %v\n%s", err, doc)
	}

	var got, want *MapSpec

	for _, c := range roundTrip.PageComponents {
		if c.ID == "map" {
			got = c.Map
		}
	}

	for _, c := range spec.PageComponents {
		if c.ID == "map" {
			want = c.Map
		}
	}

	if !reflect.DeepEqual(got, want) {
		t.Fatalf("map after round trip\n got  %+v\n want %+v", got, want)
	}
}

func TestParseCollectionMapView(t *testing.T) {
	spec, err := Parse([]byte(`
name: demo
title: Demo
summary: Demo app
models:
  - name: borehole
    fields:
      - name: holeNumber
        type: string
      - name: latitude
        type: number
      - name: longitude
        type: number
pages:
  - name: BoreholeList
    view:
      col:
        - component: list
pageComponents:
  - id: list
    kind: collection
    model: borehole
    defaultView: table
    views: [table, map]
    map:
      layers:
        - id: boreholes
          labelKey: demo.map.layer.boreholes
          model: borehole
          latField: latitude
          lonField: longitude
          labelField: holeNumber
menus:
  - id: boreholes
    labelKey: demo.menu.boreholes
    view: BoreholeList
`))
	if err != nil {
		t.Fatal(err)
	}

	comp := spec.Views[0].Components[0]

	if comp.Map == nil || len(comp.Map.Layers) != 1 || comp.Map.Layers[0].Model != "borehole" {
		t.Fatalf("collection map config = %+v", comp.Map)
	}
}

func TestCollectionMapViewRequiresMatchingLayer(t *testing.T) {
	_, err := Parse([]byte(`
name: demo
title: Demo
summary: Demo app
models:
  - name: borehole
    fields:
      - name: latitude
        type: number
      - name: longitude
        type: number
  - name: sample
    fields:
      - name: latitude
        type: number
      - name: longitude
        type: number
pages:
  - name: BoreholeList
    view:
      col:
        - component: list
pageComponents:
  - id: list
    kind: collection
    model: borehole
    defaultView: map
    views: [map]
    map:
      layers:
        - id: samples
          labelKey: demo.map.layer.samples
          model: sample
          latField: latitude
          lonField: longitude
menus:
  - id: boreholes
    labelKey: demo.menu.boreholes
    view: BoreholeList
`))
	if err == nil || !strings.Contains(err.Error(), `requires a layer for model "borehole"`) {
		t.Fatalf("err = %v", err)
	}
}

func TestMapValidationRejectsUnknownFields(t *testing.T) {
	cases := map[string]struct {
		body string
		want string
	}{
		"unknown longitude field": {
			body: strings.Replace(validMapSpecYAML, "lonField: longitude", "lonField: missing", 1),
			want: `unknown lonField "missing"`,
		},
		"unsupported shape": {
			body: strings.Replace(validMapSpecYAML, `          color: "#2563eb"`, `          color: "#2563eb"
          shape: octagon`, 1),
			want: "unsupported shape",
		},
		"empty layers": {
			body: strings.Replace(validMapSpecYAML, `      layers:
        - id: boreholes
          labelKey: demo.map.layer.boreholes
          model: borehole
          latField: latitude
          lonField: longitude
          labelField: holeNumber
          popupFields: [holeNumber]
          color: "#2563eb"`, "      layers: []", 1),
			want: "map requires layers",
		},
	}

	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := Parse([]byte(tc.body))

			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want containing %q", err, tc.want)
			}
		})
	}
}
