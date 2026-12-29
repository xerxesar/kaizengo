package appspec

import (
	"strings"
	"testing"
)

const validOverviewYAML = `
name: demo
title: Demo
summary: Demo app
models:
  - name: borehole
    fields:
      - { name: name, type: string }
      - { name: state, type: enum, values: [draft, completed] }
      - { name: depth, type: number }
      - { name: latitude, type: number }
      - { name: longitude, type: number }
pages:
  - name: DemoOverview
    view:
      col:
        - component: stats
        - component: by_state
        - component: recent
        - component: map
pageComponents:
  - id: stats
    kind: overview
    labelKey: demo.overview.stats
    overview:
      kind: stats
      items:
        - { labelKey: demo.overview.boreholes, model: borehole, view: BoreholeList }
        - { label: Completed, model: borehole, domain: [[state, "=", completed]] }
        - { label: Depth, query: demo.boreholes, aggregate: sum, field: depth }
  - id: by_state
    kind: overview
    labelKey: demo.overview.chart
    overview:
      kind: chart
      model: borehole
      xField: state
      yField: depth
      measure: sum
      type: doughnut
  - id: recent
    kind: overview
    labelKey: demo.overview.recent
    overview:
      kind: recent
      model: borehole
      limit: 5
  - id: map
    kind: overview
    labelKey: demo.overview.map
    overview:
      kind: map
      map:
        height: 20rem
        layers:
          - id: boreholes
            labelKey: demo.map.layer.boreholes
            model: borehole
            latField: latitude
            lonField: longitude
            labelField: name
menus:
  - id: overview
    labelKey: demo.menu.overview
    view: DemoOverview
`

func TestParseOverviewComponents(t *testing.T) {
	spec, err := Parse([]byte(validOverviewYAML))
	if err != nil {
		t.Fatal(err)
	}

	if len(spec.Views) != 1 || len(spec.Views[0].Components) != 4 {
		t.Fatalf("views = %+v", spec.Views)
	}

	byID := map[string]ViewComponentSpec{}

	for _, c := range spec.Views[0].Components {
		byID[c.ID] = c
	}

	stats := byID["stats"]
	if stats.Kind != "overview" || stats.Overview == nil || stats.Overview.Kind != "stats" {
		t.Fatalf("stats component = %+v", stats)
	}

	if len(stats.Overview.Items) != 3 || stats.Overview.Items[0].View != "BoreholeList" {
		t.Fatalf("stats items = %+v", stats.Overview.Items)
	}

	chart := byID["by_state"]
	if chart.Overview == nil || chart.Overview.Kind != "chart" || chart.Overview.XField != "state" {
		t.Fatalf("chart component = %+v", chart)
	}

	recent := byID["recent"]
	if recent.Overview == nil || recent.Overview.Kind != "recent" || recent.Overview.Limit != 5 {
		t.Fatalf("recent component = %+v", recent)
	}

	mapComp := byID["map"]
	if mapComp.Overview == nil || mapComp.Overview.Map == nil || len(mapComp.Overview.Map.Layers) != 1 {
		t.Fatalf("map component = %+v", mapComp)
	}
}

func TestOverviewValidationErrors(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{
			name: "unsupported kind",
			body: "kind: nope",
			want: "unsupported kind",
		},
		{
			name: "stats missing items",
			body: "kind: stats",
			want: "requires items",
		},
		{
			name: "chart unknown field",
			body: "kind: chart\n      model: borehole\n      xField: missing",
			want: "unknown xField",
		},
		{
			name: "recent unknown model",
			body: "kind: recent\n      model: missing",
			want: "unknown model",
		},
		{
			name: "map missing layers",
			body: "kind: map",
			want: "requires layers",
		},
		{
			name: "stat unknown aggregate",
			body: "kind: stats\n      items:\n        - { label: One, model: borehole, aggregate: median, field: depth }",
			want: "unsupported aggregate",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			yaml := strings.Replace(validOverviewYAML, "    overview:\n      kind: stats\n      items:\n        - { labelKey: demo.overview.boreholes, model: borehole, view: BoreholeList }\n        - { label: Completed, model: borehole, domain: [[state, \"=\", completed]] }\n        - { label: Depth, query: demo.boreholes, aggregate: sum, field: depth }", "    overview:\n      "+tc.body, 1)
			// Only replace the first component (stats) body when the test targets it.
			if tc.name == "chart unknown field" || tc.name == "recent unknown model" || tc.name == "map missing layers" {
				yaml = validOverviewYAML
				marker := "  - id: by_state\n    kind: overview\n    labelKey: demo.overview.chart\n    overview:\n      kind: chart\n      model: borehole\n      xField: state\n      yField: depth\n      measure: sum\n      type: doughnut"
				replacement := "  - id: by_state\n    kind: overview\n    labelKey: demo.overview.chart\n    overview:\n      " + tc.body
				switch tc.name {
				case "recent unknown model":
					marker = "  - id: recent\n    kind: overview\n    labelKey: demo.overview.recent\n    overview:\n      kind: recent\n      model: borehole\n      limit: 5"
					replacement = "  - id: recent\n    kind: overview\n    labelKey: demo.overview.recent\n    overview:\n      " + tc.body
				case "map missing layers":
					marker = "  - id: map\n    kind: overview\n    labelKey: demo.overview.map\n    overview:\n      kind: map\n      map:\n        height: 20rem\n        layers:\n          - id: boreholes\n            labelKey: demo.map.layer.boreholes\n            model: borehole\n            latField: latitude\n            lonField: longitude\n            labelField: name"
					replacement = "  - id: map\n    kind: overview\n    labelKey: demo.overview.map\n    overview:\n      " + tc.body
				}
				yaml = strings.Replace(yaml, marker, replacement, 1)
			}

			_, err := Parse([]byte(yaml))
			if err == nil {
				t.Fatalf("expected error containing %q", tc.want)
			}

			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %v, want %q", err, tc.want)
			}
		})
	}
}
