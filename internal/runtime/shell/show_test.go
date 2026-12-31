package shell

import (
	"context"
	"strings"
	"testing"
)

func TestExtractNamedYAML(t *testing.T) {
	doc := `
name: demo
views:
  - name: List
    kind: collection
    model: lead
  - name: Form
    kind: form
    model: lead
menus:
  - id: leads
    label: Leads
security:
  entries:
    - name: demo-member
      role: member
      effect: allow
      kind: query
      resource: demo.query.x
`
	got, err := extractNamedYAML(doc, "views", "name", "Form")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got, "name: Form") || !strings.Contains(got, "kind: form") {
		t.Fatalf("view = %q", got)
	}
	menu, err := extractNamedYAML(doc, "menus", "id", "leads")
	if err != nil || !strings.Contains(menu, "id: leads") {
		t.Fatalf("menu = %q err=%v", menu, err)
	}
	pol, err := extractPolicyYAML(doc, "demo-member")
	if err != nil || !strings.Contains(pol, "name: demo-member") {
		t.Fatalf("policy = %q err=%v", pol, err)
	}
	if _, err := extractNamedYAML(doc, "views", "name", "Nope"); err == nil {
		t.Fatal("expected missing view error")
	}
}

func TestModernPagesDomainViews(t *testing.T) {
	doc := `name: mines
pages:
  - name: MinesOverview
    view:
      col:
        - component: overview_stats
  - name: SampleList
    view:
      col:
        - component: sample_list
`
	view, err := extractViewYAML(doc, "MinesOverview")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(view, "name: MinesOverview") || !strings.Contains(view, "component: overview_stats") {
		t.Fatalf("show-view page = %q", view)
	}

	updated, err := setViewInDoc(doc, "MinesOverview", "view:\n  col:\n    - component: overview_map\n")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(updated, "overview_stats") || !strings.Contains(updated, "component: overview_map") || strings.Contains(updated, "views:") {
		t.Fatalf("set-view did not update pages:\n%s", updated)
	}

	added, err := addViewToDoc(doc, "BatchList", "", "", "", "view:\n  col:\n    - component: batch_list\n")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(added, "name: BatchList") || !strings.Contains(added, "component: batch_list") || strings.Contains(added, "views:") {
		t.Fatalf("add-view did not append to pages:\n%s", added)
	}

	removed, err := removeFromList(doc, "pages", "name", "MinesOverview")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(removed, "name: MinesOverview") || !strings.Contains(removed, "name: SampleList") {
		t.Fatalf("remove view did not update pages:\n%s", removed)
	}

	if _, err := addViewToDoc(doc, "Empty", "collection", "sample", "", ""); err == nil {
		t.Fatal("modern page add without body/path should explain pages/pageComponents")
	}
}

type domainStubExec struct{ spec string }

func (e domainStubExec) Exec(_ context.Context, _ string, _ map[string]any) (map[string]any, error) {
	return map[string]any{"platformDomain": map[string]any{
		"app": "mines", "kind": "compiled", "revision": 7, "source": "compiled", "loaded": true,
		"spec": e.spec,
	}}, nil
}

func TestDomainShowViewAndSummaryUsePages(t *testing.T) {
	doc := `name: mines
models:
  - name: sample
    fields:
      - { name: code, type: string }
queries:
  - { name: samples, list: sample }
commands:
  - { name: createSample, create: sample }
pages:
  - name: MinesOverview
    view:
      col:
        - component: overview_stats
  - name: SampleList
    view:
      col:
        - component: sample_list
pageComponents:
  - { id: overview_stats, kind: overview, labelKey: mines.overview.stats }
  - { id: sample_list, kind: collection, model: sample }
`
	s := &session{ctx: context.Background(), ex: domainStubExec{spec: doc}}

	out, data, err := domainShowNamed(s, []string{"mines", "MinesOverview"}, "views", "name", "view")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "component: overview_stats") || !strings.Contains(out, "name: MinesOverview") {
		t.Fatalf("show-view output = %q; data = %#v", out, data)
	}

	summary, _, err := domainSummary(s, []string{"mines"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(summary, "counts: models=1 queries=1 commands=1 views=2 components=2 menus=0") ||
		!strings.Contains(summary, "views: MinesOverview, SampleList") ||
		!strings.Contains(summary, "components: overview_stats, sample_list") {
		t.Fatalf("summary = %q", summary)
	}

	component, _, err := domainShowNamed(s, []string{"mines", "overview_stats"}, "pageComponents", "id", "component")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(component, "id: overview_stats") || !strings.Contains(component, "labelKey: mines.overview.stats") {
		t.Fatalf("show-component output = %q", component)
	}

	list, _, err := domainShowComponents(s, []string{"mines"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(list, "overview_stats") || !strings.Contains(list, "sample_list") {
		t.Fatalf("show-components output = %q", list)
	}
}

type componentExec struct {
	spec    string
	applied string
}

func (e *componentExec) Exec(_ context.Context, query string, vars map[string]any) (map[string]any, error) {
	if strings.Contains(query, "platformApplyDomain") {
		e.applied, _ = vars["s"].(string)
		return map[string]any{"platformApplyDomain": map[string]any{
			"changes": []any{"add component overview_trend"},
			"domain":  map[string]any{"app": "mines", "revision": 2, "spec": e.applied},
		}}, nil
	}
	return map[string]any{"platformDomain": map[string]any{
		"app": "mines", "kind": "compiled", "revision": 1, "source": "compiled", "loaded": true,
		"spec": e.spec,
	}}, nil
}

func TestDomainAddComponentCommand(t *testing.T) {
	ex := &componentExec{spec: "name: mines\npageComponents:\n  - { id: overview_stats, kind: overview }\n"}
	s := &session{ctx: context.Background(), ex: ex}
	out, _, err := cmdDomain(s, []string{
		"add-component", "mines", "overview_trend",
		"kind: overview\nlabel: Samples over time\noverview:\n  kind: chart\n  model: sample\n  xField: reportDate\n  measure: count\n  type: line\n",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out, "overview_trend") || !strings.Contains(ex.applied, "id: overview_trend") ||
		!strings.Contains(ex.applied, "xField: reportDate") {
		t.Fatalf("out=%q applied=%q", out, ex.applied)
	}
}

func TestUpsertPageComponentInDoc(t *testing.T) {
	doc := "name: mines\npageComponents:\n  - { id: overview_stats, kind: overview }\n  - { id: overview_map, kind: overview }\n"
	added, err := upsertNamedInList(doc, "pageComponents", "id", "overview_trend",
		"kind: overview\noverview:\n  kind: chart\n  model: sample\n  xField: reportDate\n  type: line\n", false, false)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(added, "id: overview_trend") || !strings.Contains(added, "xField: reportDate") {
		t.Fatalf("added component doc:\n%s", added)
	}
	if _, err := upsertNamedInList(added, "pageComponents", "id", "overview_trend", "kind: overview\n", false, false); err == nil {
		t.Fatal("add-component duplicate should fail")
	}
	replaced, err := upsertNamedInList(added, "pageComponents", "id", "overview_trend", "kind: overview\nlabel: Updated\n", true, true)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(replaced, "xField: reportDate") || !strings.Contains(replaced, "label: Updated") {
		t.Fatalf("set-component did not replace:\n%s", replaced)
	}
}

func TestTedSoftPayload(t *testing.T) {
	out, data, err := tedSoft("domain set-view demo List", "kind: collection\n")
	if err == nil || data == nil {
		t.Fatalf("want soft error + data, got err=%v data=%v", err, data)
	}
	m, _ := data.(map[string]any)
	if m["ted"] != true || m["command"] != "domain set-view demo List" {
		t.Fatalf("payload = %#v", m)
	}
	if !strings.Contains(out, "open terminal editor") || !strings.Contains(out, "kind: collection") {
		t.Fatalf("output = %q", out)
	}
}
