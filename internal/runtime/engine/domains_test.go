package engine

import (
	"os"
	"reflect"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/install"
)

const crmDoc = `
name: crm
title: CRM
summary: Leads
models:
  - name: lead
    fields:
      - { name: title, type: string, required: true }
      - { name: amount, type: number }
queries:
  - { name: leads, list: lead }
commands:
  - { name: addLead, create: lead }
  - { name: score, returns: int }
security:
  entries:
    - { name: crm-member-leads, role: member, effect: allow, kind: query, resource: crm.query.crmLeads }
`

func testDomains() *Domains {
	host := module.NewHost(nil, nil)
	host.Loaded = []module.Manifest{{Name: "home"}}
	return NewDomains(host, module.NewRegistry(), nil)
}

func TestDynamicParseAcceptsInlineSecurity(t *testing.T) {
	spec, err := testDomains().parseDynamic(crmDoc)
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Security.Entries) != 1 || spec.Security.Entries[0].Resource != "crm.query.crmLeads" {
		t.Fatalf("security = %+v", spec.Security)
	}
	if !spec.EnableExtensions {
		t.Fatal("dynamic apps must enable extensions for plugin hooks")
	}
}

func TestDynamicParseAcceptsDeclarativeShell(t *testing.T) {
	doc := crmDoc + `
nav:
  label: CRM
  route: crm
menus:
  - id: leads
    label: Leads
    model: lead
locales:
  - id: en
    name: English
    dir: ltr
    messages:
      crm.menu.leads: Leads
keymap:
  bindings:
    - id: focus_leads
      action: nav.crm
      keys: alt+l
      label: Leads
`
	spec, err := testDomains().parseDynamic(doc)
	if err != nil {
		t.Fatal(err)
	}
	if spec.Nav.Route != "crm" || len(spec.Menus) != 1 || spec.Menus[0].Model != "lead" {
		t.Fatalf("shell = nav %+v menus %+v", spec.Nav, spec.Menus)
	}
	if spec.Locales[0].Messages["crm.menu.leads"] != "Leads" || len(spec.Keymap.Bindings) != 1 {
		t.Fatalf("locales/keymap = %+v %+v", spec.Locales, spec.Keymap)
	}
}

func TestDynamicParseRejects(t *testing.T) {
	cases := map[string]string{
		"reserved": "name: core\ntitle: x\nsummary: y\n",
		"schema":   "name: crm\ntitle: x\nsummary: y\nschema: identity\n",
		"extends":  "name: crm\ntitle: x\nsummary: y\textends:\n  - { point: model.crm.lead.beforeCreate, handler: check }\n",
		"virtual":  "name: crm\ntitle: x\nsummary: y\nmodels:\n  - { name: lead, virtual: true, fields: [{ name: title, type: string }] }\n",
		"depends":  "name: crm\ntitle: x\nsummary: y\ndepends: [missing]\n",
		"include":  "name: crm\ntitle: x\nsummary: y\nmodels: [models/lead]\n",
	}
	d := testDomains()
	for name, doc := range cases {
		if _, err := d.parseDynamic(doc); err == nil {
			t.Errorf("%s: expected error", name)
		}
	}
}

func TestRequireFullCompiledDocument(t *testing.T) {
	base := &appspec.AppSpec{
		Name:     "mines",
		Models:   []appspec.ModelSpec{{Name: "sample"}},
		Queries:  []appspec.QuerySpec{{Name: "samples"}},
		Commands: []appspec.CommandSpec{{Name: "createSample"}},
	}
	partial := "name: mines\ntitle: Mines\npageComponents:\n  - id: chart\n"
	err := requireFullCompiledDocument("mines", partial, base)
	if err == nil || !strings.Contains(err.Error(), "full domain document") || !strings.Contains(err.Error(), "models") {
		t.Fatalf("partial document error = %v", err)
	}
	full := "name: mines\ntitle: Mines\nmodels: []\nqueries: []\ncommands: []\n"
	if err := requireFullCompiledDocument("mines", full, base); err != nil {
		t.Fatalf("full document rejected: %v", err)
	}
}

func TestDiffSpecs(t *testing.T) {
	d := testDomains()
	old, err := d.parseDynamic(crmDoc)
	if err != nil {
		t.Fatal(err)
	}
	next, err := d.parseDynamic(strings.Replace(crmDoc,
		"      - { name: amount, type: number }",
		"      - { name: amount, type: number }\n      - { name: owner, type: string }", 1))
	if err != nil {
		t.Fatal(err)
	}
	changes, err := diffSpecs(&old, next)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(changes, []string{"add field lead.owner (string)"}) {
		t.Fatalf("changes = %v", changes)
	}

	retyped, err := d.parseDynamic(strings.Replace(crmDoc, "type: number", "type: int", 1))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := diffSpecs(&old, retyped); err == nil {
		t.Fatal("expected type change to be rejected")
	}

	removed, err := d.parseDynamic(strings.Replace(crmDoc,
		"      - { name: amount, type: number }\n", "", 1))
	if err != nil {
		t.Fatal(err)
	}
	soft, err := diffSpecs(&old, removed)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(soft, []string{"remove field lead.amount (column kept)"}) {
		t.Fatalf("soft remove = %v", soft)
	}

	same, _ := diffSpecs(&old, old)
	if !reflect.DeepEqual(same, []string{"no changes"}) {
		t.Fatalf("same = %v", same)
	}
}

func TestDiffSpecsViewUpdate(t *testing.T) {
	formFields := func(fields ...appspec.ViewFormItem) appspec.FormViewLayout {
		return appspec.FormViewLayout{{Kind: appspec.FormItemCol, Children: fields}}
	}
	base := appspec.AppSpec{Name: "hellospec", Title: "Hello", Views: []appspec.ViewSpec{
		{Name: "GreetingForm", Kind: "form", Model: "greeting", FormView: formFields(appspec.FormField("message"))},
	}}
	next := base
	next.Views = []appspec.ViewSpec{
		{Name: "GreetingForm", Kind: "form", Model: "greeting", FormView: formFields(
			appspec.FormField("message"), appspec.FormField("okok"),
		)},
	}
	changes, err := diffSpecs(&base, next)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(changes, []string{"update view GreetingForm"}) {
		t.Fatalf("changes = %v", changes)
	}
}

func TestMigrationRequiredMentionsPrePost(t *testing.T) {
	err := migrationRequiredError([]MigrationHint{{Path: "models.x.fields.y", Hint: "new column", Stub: "-- UPDATE"}})
	if err == nil {
		t.Fatal("expected error")
	}
	msg := err.Error()
	for _, want := range []string{"--migrate-pre", "--migrate=", "--migrate-go", "--no-migrate"} {
		if !strings.Contains(msg, want) {
			t.Errorf("missing %q in:\n%s", want, msg)
		}
	}
}

func TestPendingMigrateStash(t *testing.T) {
	d := testDomains()
	hints := []MigrationHint{{Path: "models.lead.fields.scratch", Hint: "new column", Stub: "-- UPDATE"}}
	d.setPendingMigrate("crm", "name: crm\n", hints)
	proposed, got, ok := d.PendingMigrate("crm")
	if !ok || proposed != "name: crm\n" || len(got) != 1 || got[0].Path != hints[0].Path {
		t.Fatalf("pending = %q %+v ok=%v", proposed, got, ok)
	}
	info := DomainInfo{App: "crm"}
	if _, _, ok := d.PendingMigrate("crm"); ok {
		info.MigratePending = true
	}
	if !info.MigratePending {
		t.Fatal("expected MigratePending")
	}
	d.clearPendingMigrate("crm")
	if _, _, ok := d.PendingMigrate("crm"); ok {
		t.Fatal("expected cleared")
	}
}

func TestDataMigrationNeeded(t *testing.T) {
	prev := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{
		{Name: "lead", Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString},
			{Name: "okok", Type: appspec.TypeString},
		}},
	}}
	next := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{
		{Name: "lead", Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString},
			{Name: "ok", Type: appspec.TypeString},
		}},
	}}
	hints := dataMigrationNeeded(&prev, next)
	if len(hints) < 2 {
		t.Fatalf("hints = %+v", hints)
	}
	paths := map[string]bool{}
	for _, h := range hints {
		paths[h.Path] = true
	}
	if !paths["models.lead.fields.okok"] || !paths["models.lead.fields.ok"] {
		t.Fatalf("paths = %v", paths)
	}
}

func TestForceDropDDL(t *testing.T) {
	prev := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{
		{Name: "lead", Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString},
			{Name: "amount", Type: appspec.TypeNumber, Indexed: true},
			{Name: "tags", Type: appspec.TypeMany2Many, Relation: "category"},
		}, Indexes: []appspec.IndexSpec{{Name: "lead_title", Fields: []string{"title"}}}},
	}}
	next := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{
		{Name: "lead", Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString},
		}},
	}}
	joined := strings.Join(forceDropDDL("crm", prev, next), "\n")
	for _, want := range []string{
		`DROP COLUMN IF EXISTS "amount"`,
		`DROP INDEX IF EXISTS "crm"."idx_leads_amount"`,
		`DROP TABLE IF EXISTS "crm"."lead_tags_rel"`,
		`DROP INDEX IF EXISTS "crm"."lead_title"`,
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("missing %q in:\n%s", want, joined)
		}
	}
}

func TestSpecFromTipSnapshotAndOverlay(t *testing.T) {
	d := testDomains()
	full, err := d.parseDynamic(crmDoc)
	if err != nil {
		t.Fatal(err)
	}
	doc, err := appspec.MarshalDomain(full)
	if err != nil {
		t.Fatal(err)
	}
	got, err := d.specFromTip(nil, &app.DomainRevision{Layer: app.LayerRevision, Spec: string(doc)})
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "crm" || len(got.Models) != 1 {
		t.Fatalf("snapshot tip = %+v", got)
	}

	base := appspec.AppSpec{Name: "crm", Title: "CRM", Summary: "Leads", Models: []appspec.ModelSpec{
		{Name: "lead", Fields: []appspec.FieldSpec{{Name: "title", Type: appspec.TypeString}}},
	}}
	overlay := `name: crm
models:
  - name: lead
    fields:
      - { name: amount, type: number }
`
	merged, err := d.specFromTip(&base, &app.DomainRevision{Layer: app.LayerOverlay, Spec: overlay})
	if err != nil {
		t.Fatal(err)
	}
	// title + amount, plus injected default context fields.
	names := map[string]bool{}
	for _, f := range merged.Models[0].Fields {
		names[f.Name] = true
	}
	for _, want := range []string{"title", "amount", "companyId", "projectId", "siteId"} {
		if !names[want] {
			t.Fatalf("overlay merge missing %q in %+v", want, merged.Models[0].Fields)
		}
	}
}

func TestModelDDLIsAdditive(t *testing.T) {
	stmts := modelDDL("crm", appspec.ModelSpec{Name: "lead", Fields: []appspec.FieldSpec{
		{Name: "title", Type: appspec.TypeString},
		{Name: "amount", Type: appspec.TypeNumber, Indexed: true},
		{Name: "data", Type: appspec.TypeJSONB},
		{Name: "lines", Type: appspec.TypeOne2Many, Relation: "line", Inverse: "lead"},
	}}, true)
	joined := strings.Join(stmts, "\n")
	for _, want := range []string{
		`CREATE TABLE IF NOT EXISTS "crm"."leads"`,
		`ADD COLUMN IF NOT EXISTS "title" TEXT NOT NULL DEFAULT ''`,
		`ADD COLUMN IF NOT EXISTS "amount" DOUBLE PRECISION NOT NULL DEFAULT 0`,
		`ADD COLUMN IF NOT EXISTS "data" JSONB NOT NULL DEFAULT '{}'::jsonb`,
		`CREATE INDEX IF NOT EXISTS "idx_leads_amount" ON "crm"."leads" ("org_id", "amount")`,
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("missing %q in:\n%s", want, joined)
		}
	}
	if strings.Contains(joined, `"lines"`) || strings.Contains(joined, "DROP") {
		t.Fatalf("unexpected DDL:\n%s", joined)
	}
}

func TestRelationDDL(t *testing.T) {
	spec := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{
		{Name: "category", Fields: []appspec.FieldSpec{{Name: "name", Type: appspec.TypeString}}},
		{Name: "lead", Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString, Unique: true},
			{Name: "note", Type: appspec.TypeJSON},
			{Name: "meta", Type: appspec.TypeJSONB},
			{Name: "owner", Type: appspec.TypeMany2One, Relation: "category", Required: true},
			{Name: "categoryId", Type: appspec.TypeMany2One, Relation: "category", OnDelete: "set null"},
			{Name: "tags", Type: appspec.TypeMany2Many, Relation: "category"},
			{Name: "lines", Type: appspec.TypeOne2Many, Relation: "category", Inverse: "leadId"},
		}, Indexes: []appspec.IndexSpec{
			{Name: "lead_note_gin", Fields: []string{"note"}, Method: "gin"},
		}},
	}}
	lead := spec.Models[1]
	joined := strings.Join(modelDDL("crm", lead, true), "\n")
	for _, want := range []string{
		`ADD COLUMN IF NOT EXISTS "owner" TEXT NOT NULL`,
		`ADD COLUMN IF NOT EXISTS "category_id" TEXT NULL`,
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("missing %q in:\n%s", want, joined)
		}
	}
	if strings.Contains(joined, `"tags"`) {
		t.Fatalf("many2many must not add a column:\n%s", joined)
	}
	rel := strings.Join(relationDDL("crm", spec, []newColumn{
		{Model: "lead", Field: "owner"},
		{Model: "lead", Field: "categoryId"},
	}), "\n")
	for _, want := range []string{
		`CREATE INDEX IF NOT EXISTS "idx_leads_owner_org"`,
		`CREATE UNIQUE INDEX IF NOT EXISTS "uidx_leads_title" ON "crm"."leads" ("org_id", "title") WHERE deleted = false`,
		`USING gin (to_tsvector('simple', "note"))`,
		`CREATE TABLE IF NOT EXISTS "crm"."lead_tags_rel"`,
		`PRIMARY KEY (org_id, left_id, right_id)`,
		`REFERENCES "crm"."categories" ("id") ON DELETE RESTRICT`,
		`ON DELETE SET NULL`,
		`idx_categories_lead_id_org`,
	} {
		if !strings.Contains(rel, want) {
			t.Errorf("missing %q in:\n%s", want, rel)
		}
	}
}

func TestIndexRefinements(t *testing.T) {
	spec := appspec.AppSpec{Name: "crm", Models: []appspec.ModelSpec{{
		Name: "lead",
		Fields: []appspec.FieldSpec{
			{Name: "title", Type: appspec.TypeString},
			{Name: "note", Type: appspec.TypeText},
		},
		Indexes: []appspec.IndexSpec{{
			Name: "lead_title", Fields: []string{"title"}, Orders: []string{"desc"},
			Include: []string{"note"}, Where: "title <> ''",
		}},
	}}}
	rel := strings.Join(relationDDL("crm", spec, nil), "\n")
	for _, want := range []string{
		`"title" DESC`,
		`INCLUDE ("note")`,
		`WHERE "title" <> ''`,
	} {
		if !strings.Contains(rel, want) {
			t.Fatalf("missing %q in:\n%s", want, rel)
		}
	}
}

func TestSchemaDDLOnlyCoversLayerAdditions(t *testing.T) {
	base := appspec.AppSpec{Name: "hr", Models: []appspec.ModelSpec{
		{Name: "employee", Fields: []appspec.FieldSpec{{Name: "name", Type: appspec.TypeString}}},
	}}
	eff := base
	eff.Models = []appspec.ModelSpec{
		{Name: "employee", Fields: []appspec.FieldSpec{{Name: "name", Type: appspec.TypeString}, {Name: "badge", Type: appspec.TypeInt}}},
		{Name: "team", Fields: []appspec.FieldSpec{{Name: "label", Type: appspec.TypeString}}},
	}
	ddl := schemaDDL(base, eff, false)
	if len(ddl) != 2 || ddl[0].create || len(ddl[0].model.Fields) != 1 || ddl[0].model.Fields[0].Name != "badge" || !ddl[1].create {
		t.Fatalf("ddl = %+v", ddl)
	}
	joined := strings.Join(modelDDL("hr", ddl[0].model, ddl[0].create), "\n")
	if strings.Contains(joined, "CREATE TABLE") || strings.Contains(joined, `"name"`) || !strings.Contains(joined, `"badge" BIGINT`) {
		t.Fatalf("unexpected DDL:\n%s", joined)
	}
	if got := schemaDDL(base, base, false); len(got) != 0 {
		t.Fatalf("base alone must not touch migrated tables: %+v", got)
	}
	if got := schemaDDL(base, base, true); len(got) != 1 || !got[0].create {
		t.Fatalf("autoSchema ensures every table: %+v", got)
	}
}

func workflowSpec(message string) appspec.AppSpec {
	return appspec.AppSpec{
		Name: "demo", Title: "Demo", Summary: "s",
		Workflows: []appspec.WorkflowSpec{{
			Name:    "approve",
			Trigger: appspec.WorkflowTriggerSpec{Command: "post"},
			Steps: []appspec.WorkflowStepSpec{{
				ID: "tell", Type: "notify", Message: message,
			}},
		}},
	}
}

func TestAncestorIgnoresRebaseTips(t *testing.T) {
	seed, err := appspec.MarshalDomain(workflowSpec("seed"))
	if err != nil {
		t.Fatal(err)
	}
	custom, err := appspec.MarshalDomain(workflowSpec("mine"))
	if err != nil {
		t.Fatal(err)
	}
	next, err := appspec.MarshalDomain(workflowSpec("seed-v2"))
	if err != nil {
		t.Fatal(err)
	}
	// Newest first, matching domain history. The rebase tip holds the customization.
	hist := []app.DomainRevision{
		{Source: SourceBaseline, Spec: string(next)},
		{Source: SourceRebase, Spec: string(custom)},
		{Source: SourceCompiled, Spec: string(seed)},
	}
	got := ancestorFromHistory(hist)
	if len(got.Workflows) != 1 || got.Workflows[0].Steps[0].Message != "seed-v2" {
		t.Fatalf("ancestor = %+v", got.Workflows)
	}
	if isPureCodeTip(&app.DomainRevision{Source: SourceGraphQL, Layer: app.LayerBase}) {
		t.Fatal("a graphql tip is not pure code")
	}
	if !isPureCodeTip(&app.DomainRevision{Source: SourceCompiled}) || !isPureCodeTip(&app.DomainRevision{Layer: app.LayerBase}) {
		t.Fatal("compiled and legacy base tips are pure code")
	}
}

func TestProcureMain2ThreeWayConflictCount(t *testing.T) {
	paths := []string{"/tmp/procure-anc.yaml", "/tmp/procure-tip.yaml", "/tmp/procure-code.yaml"}
	for _, p := range paths {
		if _, err := os.Stat(p); err != nil {
			t.Skip("missing " + p + " (run kaizen domain show to create fixtures)")
		}
	}
	load := func(p string) appspec.AppSpec {
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		s, err := appspec.DecodeDocument(b)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	loadValid := func(p string) appspec.AppSpec {
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		s, err := appspec.Parse(b)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	anc, ours := load(paths[0]), load(paths[1])
	theirs := loadValid(paths[2])
	got, err := appspec.MergeThreeWay(anc, ours, theirs, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Conflicts) == 0 {
		t.Fatalf("expected conflicts between main2 tip and repo code, got 0")
	}
	found := false
	for _, c := range got.Conflicts {
		if strings.Contains(c.Path, "workflows.purchaseApproval") {
			found = true
		}
	}
	if !found {
		t.Fatalf("missing workflow conflict in %+v", got.Conflicts)
	}
}

func TestResolvedRebaseTakesCodeOverInvalidTipWorkflow(t *testing.T) {
	paths := []string{"/tmp/procure-anc.yaml", "/tmp/procure-tip.yaml", "/tmp/procure-code.yaml"}
	for _, p := range paths {
		if _, err := os.Stat(p); err != nil {
			t.Skip("missing " + p)
		}
	}
	decode := func(p string) appspec.AppSpec {
		b, _ := os.ReadFile(p)
		s, err := appspec.DecodeDocument(b)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	parse := func(p string) appspec.AppSpec {
		b, _ := os.ReadFile(p)
		s, err := appspec.Parse(b)
		if err != nil {
			t.Fatal(err)
		}
		return s
	}
	anc, ours, theirs := decode(paths[0]), decode(paths[1]), parse(paths[2])
	got, err := appspec.MergeThreeWayOpts(anc, ours, theirs, appspec.MergeOpts{
		Resolve: map[string]string{"workflows.purchaseApproval": "theirs"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Conflicts) != 0 {
		t.Fatalf("conflicts = %+v", got.Conflicts)
	}
	if err := got.Spec.Validate(); err != nil {
		t.Fatalf("merged: %v", err)
	}
	wf := got.Spec.Workflows[0]
	for _, w := range got.Spec.Workflows {
		if w.Name == "purchaseApproval" {
			wf = w
		}
	}
	if wf.Steps[0].ID != "byAmount" {
		t.Fatalf("workflow = %+v", wf.Steps)
	}
}

func TestMergeUsesInvalidTipWithoutValidate(t *testing.T) {
	seed := workflowSpec("seed")
	// Tip hold step missing command: — valid YAML, invalid spec.
	invalidTip := appspec.AppSpec{
		Name: "demo", Title: "Demo", Summary: "s",
		Workflows: []appspec.WorkflowSpec{{
			Name:    "approve",
			Trigger: appspec.WorkflowTriggerSpec{Command: "post"},
			Steps: []appspec.WorkflowStepSpec{{
				ID: "gate", Type: "hold", Message: "wait",
			}},
		}},
	}
	if err := invalidTip.Validate(); err == nil {
		t.Fatal("expected invalid hold tip")
	}
	next := workflowSpec("seed-v2")
	got, err := appspec.MergeThreeWay(seed, invalidTip, next, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Conflicts) != 1 || !strings.Contains(got.Conflicts[0].Path, "workflows.approve") {
		t.Fatalf("conflicts = %+v", got.Conflicts)
	}
}

func TestCustomizedWorkflowConflictsAgainstCodeBaseline(t *testing.T) {
	seed := workflowSpec("seed")
	custom := workflowSpec("mine")
	next := workflowSpec("seed-v2")
	// The bug: treating the rebase tip as the ancestor makes ancestor == ours,
	// so the new seed replaces the customization with no conflict.
	silent, err := appspec.MergeThreeWay(custom, custom, next, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(silent.Conflicts) != 0 || silent.Spec.Workflows[0].Steps[0].Message == "mine" {
		t.Fatalf("rebase-as-ancestor should take the seed, got %+v", silent)
	}
	kept, err := appspec.MergeThreeWay(seed, custom, next, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(kept.Conflicts) != 1 || !strings.Contains(kept.Conflicts[0].Path, "workflows.approve") {
		t.Fatalf("conflicts = %+v", kept.Conflicts)
	}
	if kept.Spec.Workflows[0].Steps[0].Message != "mine" {
		t.Fatalf("tip kept = %q", kept.Spec.Workflows[0].Steps[0].Message)
	}
	if !strings.Contains(kept.Conflicts[0].Ours, "mine") || !strings.Contains(kept.Conflicts[0].Theirs, "seed-v2") {
		t.Fatalf("sides = %+v", kept.Conflicts[0])
	}
	untouched, err := appspec.MergeThreeWay(seed, seed, next, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(untouched.Conflicts) != 0 || untouched.Spec.Workflows[0].Steps[0].Message != "seed-v2" {
		t.Fatalf("untouched workflow should take the seed, got %+v msg=%q", untouched.Conflicts, untouched.Spec.Workflows[0].Steps[0].Message)
	}
}

func TestMountStoredTipSkipsOrphanedCompiledTip(t *testing.T) {
	compiledTip := app.DomainRevision{App: "approval", Layer: app.LayerRevision, Source: SourceCompiled, Spec: "name: approval\n"}
	if mountStoredTip(compiledTip, false) {
		t.Fatal("pure compiled tip with no compiled module must not mount (renamed/removed app resurrects)")
	}
	if mountStoredTip(compiledTip, true) {
		t.Fatal("compiled module already mounts its tip")
	}
	dynamicTip := app.DomainRevision{App: "crm", Layer: app.LayerRevision, Source: SourceGraphQL, Spec: "name: crm\n"}
	if !mountStoredTip(dynamicTip, false) {
		t.Fatal("runtime-created dynamic app should mount")
	}
	customized := app.DomainRevision{App: "legacy", Layer: app.LayerRevision, Source: SourceRebase, Spec: "name: legacy\n"}
	if !mountStoredTip(customized, false) {
		t.Fatal("customized tip should mount as dynamic")
	}
	if mountStoredTip(app.DomainRevision{App: "gone", Source: SourceGraphQL, Spec: "  "}, false) {
		t.Fatal("empty tip must not mount")
	}
	legacyBase := app.DomainRevision{App: "old", Layer: app.LayerBase, Spec: "name: old\n"}
	if mountStoredTip(legacyBase, false) {
		t.Fatal("legacy base (pure code) tip must not mount")
	}
}

func TestCompiledOriginFromHistory(t *testing.T) {
	// Customized formerly-compiled app: latest tip is graphql, but history
	// contains the compiled seed. LoadAll must treat it as an orphan, not a
	// dynamic app, once its module leaves the registry.
	customized := []app.DomainRevision{
		{App: "approval", Source: SourceGraphQL, Layer: app.LayerRevision},
		{App: "approval", Source: SourceCompiled, Layer: app.LayerRevision},
	}
	if !compiledOrigin(customized) {
		t.Fatal("compiled seed in history marks compiled origin")
	}
	if !compiledOrigin([]app.DomainRevision{{App: "x", Source: SourceBaseline}}) {
		t.Fatal("baseline ancestor marks compiled origin")
	}
	if !compiledOrigin([]app.DomainRevision{{App: "x", Layer: app.LayerBase}}) {
		t.Fatal("legacy base layer marks compiled origin")
	}
	dynamicOnly := []app.DomainRevision{
		{App: "crm", Source: SourceGraphQL, Layer: app.LayerRevision},
		{App: "crm", Source: SourceRestore, Layer: app.LayerRevision},
		{App: "crm", Source: "plugin:notes", Layer: app.LayerRevision},
	}
	if compiledOrigin(dynamicOnly) {
		t.Fatal("genuine dynamic/plugin history must not mark compiled origin")
	}
	if compiledOrigin(nil) {
		t.Fatal("empty history is not compiled origin")
	}
}
