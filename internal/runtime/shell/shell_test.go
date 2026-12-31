package shell

import (
	"context"
	"reflect"
	"strings"
	"testing"
)

func TestAddFieldToDoc(t *testing.T) {
	doc := "name: crm # sales\nmodels:\n  - name: lead\n    fields:\n      - name: title\n        type: string\n  - name: deal\n"
	got, err := addFieldToDoc(doc, "lead", newField{Name: "stage", Type: "enum", Values: []string{"new", "won"}, Required: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"# sales", "- name: stage\n        type: enum\n        required: true\n        values: [new, won]"} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %q in:\n%s", want, got)
		}
	}
	got, err = addFieldToDoc(doc, "deal", newField{Name: "amount", Type: "float"})
	if err != nil || !strings.Contains(got, "  - name: deal\n    fields:\n      - name: amount\n        type: float") {
		t.Fatalf("err %v, doc:\n%s", err, got)
	}
	if _, err := addFieldToDoc(doc, "lead", newField{Name: "title", Type: "string"}); err == nil {
		t.Fatal("expected duplicate field error")
	}
	if _, err := addFieldToDoc(doc, "nope", newField{Name: "x", Type: "string"}); err == nil {
		t.Fatal("expected missing model error")
	}
	got, err = addFieldToDoc(doc, "lead", newField{Name: "owner", Type: "many2one", Relation: "crm.user", Unique: true, OnDelete: "set null"})
	if err != nil || !strings.Contains(got, "unique: true") || !strings.Contains(got, "onDelete: set null") {
		t.Fatalf("err %v, doc:\n%s", err, got)
	}
}

func TestSetViewAndRemoveField(t *testing.T) {
	doc := `name: hellospec
models:
  - name: greeting
    fields:
      - { name: message, type: string }
      - { name: okok, type: string }
views:
  - name: GreetingForm
    kind: form
    model: greeting
    view:
      col:
        - field: message
`
	got, err := setViewInDoc(doc, "GreetingForm", "kind: form\nmodel: greeting\nview:\n  col:\n    - field: message\n    - field: okok\n")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got, "field: okok") {
		t.Fatalf("set-view missing okok:\n%s", got)
	}
	soft, err := removeFieldFromDoc(got, "greeting", "okok")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(soft, "name: okok") {
		t.Fatalf("field still present:\n%s", soft)
	}
	if _, err := removeFieldFromDoc(doc, "greeting", "missing"); err == nil {
		t.Fatal("expected missing field error")
	}
}

func TestSetFieldRenameInDoc(t *testing.T) {
	doc := `name: hellospec
models:
  - name: greeting
    fields:
      - name: message
        type: string
      - name: okok
        type: string
        required: true
        indexed: true
    search:
      fields: [message, okok]
views:
  - name: GreetingForm
    kind: form
    model: greeting
    view:
      col:
        - field: message
        - field: okok
  - name: GreetingList
    kind: collection
    model: greeting
    groupBy: [okok]
    columns:
      - field: okok
`
	got, err := setFieldInDoc(doc, "greeting", "okok", newField{Name: "ok", Type: "string"})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"name: ok",
		"required: true",
		"indexed: true",
		"field: ok",
		"groupBy: [ok]",
		"fields: [message, ok]",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %q in:\n%s", want, got)
		}
	}
	if strings.Contains(got, "okok") {
		t.Fatalf("okok still present:\n%s", got)
	}
	if _, err := setFieldInDoc(doc, "greeting", "okok", newField{Name: "message", Type: "string"}); err == nil {
		t.Fatal("expected duplicate name error")
	}
}

func TestAddIndexAndScreenToDoc(t *testing.T) {
	doc := "name: crm\nmodels:\n  - name: lead\n    fields:\n      - name: title\n        type: string\n"
	got, err := addIndexToDoc(doc, "lead", "lead_title", "gin", true, []string{"title", "stage"}, nil, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"indexes:", "name: lead_title", "fields: [title, stage]", "unique: true", "method: gin"} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %q in:\n%s", want, got)
		}
	}
	board, err := addViewToDoc(doc, "LeadBoard", "collection", "lead", "", "columns:\n  - field: title\n    width: 2fr\n")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"views:", "name: LeadBoard", "kind: collection", "model: lead", "field: title", "width: 2fr"} {
		if !strings.Contains(board, want) {
			t.Fatalf("missing %q in:\n%s", want, board)
		}
	}
	page, err := addViewToDoc(doc, "LeadPage", "", "", "views/Lead.page.tsx", "")
	if err != nil || !strings.Contains(page, "path: views/Lead.page.tsx") {
		t.Fatalf("err %v, doc:\n%s", err, page)
	}
	if _, err := addViewToDoc(board, "LeadBoard", "form", "lead", "", ""); err == nil {
		t.Fatal("expected duplicate view error")
	}
}

func TestSplit(t *testing.T) {
	got, err := split(`run crm.addLead title="Big deal" note='it''s' tags=a,b`)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"run", "crm.addLead", "title=Big deal", "note=its", "tags=a,b"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestSplitHeredoc(t *testing.T) {
	got, err := split("domain apply --dry-run <<EOF\nname: crm\ntitle: CRM\nEOF")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"domain", "apply", "--dry-run", "name: crm\ntitle: CRM\n"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	if _, err := split("domain apply <<EOF\nname: crm"); err == nil {
		t.Fatal("expected missing terminator error")
	}
}

func TestHeredocPending(t *testing.T) {
	cases := map[string]bool{
		"query crm.leads":                  false,
		"domain apply <<EOF":               true,
		"domain apply <<EOF\nname: x":      true,
		"domain apply <<EOF\nname: x\nEOF": false,
	}
	for in, want := range cases {
		if got := HeredocPending(in); got != want {
			t.Errorf("HeredocPending(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestSplitBackslashContinuation(t *testing.T) {
	got, err := split("domain add-field hellospec.greeting ok string --migrate=\"UPDATE greetings \\\nSET ok = okok || '$' WHERE ok = '';\"")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"domain", "add-field", "hellospec.greeting", "ok", "string", "--migrate=UPDATE greetings SET ok = okok || '$' WHERE ok = '';"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	if _, err := split("foo \\"); err == nil {
		t.Fatal("expected trailing backslash error")
	}
}

func TestSplitOpenQuoteMultiline(t *testing.T) {
	got, err := split("domain add-field x.y ok string --migrate=\"\nUPDATE t SET a = 1;\n\"")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"domain", "add-field", "x.y", "ok", "string", "--migrate=\nUPDATE t SET a = 1;\n"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
	if _, err := split("domain apply --migrate=\"oops"); err == nil {
		t.Fatal("expected unterminated quote")
	}
}

func TestSplitMigrateEqualsWithHeredoc(t *testing.T) {
	got, err := split("domain apply --migrate=\"ALTER TABLE t RENAME COLUMN a TO b;\" <<EOF\nname: hellospec\nEOF")
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"domain", "apply", "--migrate=ALTER TABLE t RENAME COLUMN a TO b;", "name: hellospec\n"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestInputPending(t *testing.T) {
	cases := map[string]bool{
		"query crm.leads":                                           false,
		"domain apply <<EOF":                                        true,
		"domain apply <<EOF\nname: x\nEOF":                          false,
		"domain add-field x.y ok string --migrate=\"":               true,
		"domain add-field x.y ok string --migrate=\"\nUPDATE t\n\"": false,
		"foo \\":      true,
		"foo \\\nbar": false,
		`--migrate="UPDATE greetings SET ok = okok || '$'"`: false,
	}
	for in, want := range cases {
		if got := InputPending(in); got != want {
			t.Errorf("InputPending(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestQuoteRoundTrip(t *testing.T) {
	args := []string{"run", "crm.addLead", `title=Big "deal"`, `note=a\b`, "x<<y", ""}
	parts := make([]string, len(args))
	for i, a := range args {
		parts[i] = Quote(a)
	}
	got, err := split(strings.Join(parts, " "))
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, args) {
		t.Fatalf("got %q, want %q", got, args)
	}
}

var addLead = operation{
	App: "crm", Kind: "command", Name: "addLead", Field: "crmAddLead", Operation: "mutation",
	Args: []opArg{
		{Name: "amount", Type: "Float"},
		{Name: "tags", Type: "[String!]"},
		{Name: "title", Type: "String!", Required: true},
	},
	ReturnFields: []string{"id", "title", "createdAt"},
}

func TestInvocationDocument(t *testing.T) {
	inv, err := parseInvocation(addLead, []string{"title=123", "amount=9.5", "tags=a,b"})
	if err != nil {
		t.Fatal(err)
	}
	doc, vars := inv.document(addLead)
	wantDoc := "mutation($amount: Float, $tags: [String!], $title: String!) { crmAddLead(amount: $amount, tags: $tags, title: $title) { id title } }"
	if doc != wantDoc {
		t.Fatalf("doc = %s", doc)
	}
	if vars["title"] != "123" || vars["amount"] != 9.5 || !reflect.DeepEqual(vars["tags"], []any{"a", "b"}) {
		t.Fatalf("vars = %#v", vars)
	}
	if cols := inv.columns(addLead); !reflect.DeepEqual(cols, []string{"id", "title"}) {
		t.Fatalf("columns = %v", cols)
	}
	all, err := parseInvocation(addLead, []string{"title=123", "--all"})
	if err != nil {
		t.Fatal(err)
	}
	if allDoc, _ := all.document(addLead); !strings.Contains(allDoc, "createdAt") {
		t.Fatalf("--all doc missing audit field: %s", allDoc)
	}
}

func TestCoerceInputObject(t *testing.T) {
	v, err := coerce("ListViewPresetInput!", `{"model":"crm.lead","label":"Won"}`)
	if err != nil {
		t.Fatal(err)
	}
	if m, ok := v.(map[string]any); !ok || m["label"] != "Won" {
		t.Fatalf("got %#v", v)
	}
	if v, _ := coerce("String", `{"kept":"as string"}`); v != `{"kept":"as string"}` {
		t.Fatalf("String coerced to %#v", v)
	}
}

func TestInvocationErrors(t *testing.T) {
	for _, args := range [][]string{{}, {"title=x", "nope=1"}, {"title=x", "amount=abc"}, {"title"}} {
		if _, err := parseInvocation(addLead, args); err == nil {
			t.Errorf("%v: expected error", args)
		}
	}
}

func TestInvocationValidationHints(t *testing.T) {
	op := operation{
		App: "mines", Kind: "command", Name: "createBorehole", Field: "minesCreateBorehole", Operation: "mutation",
		Args: []opArg{
			{Name: "coordSystem", Type: "String", Values: []string{"32637", "32638", "32639"}, Default: "32639"},
			{Name: "pageSize", Type: "Int"},
		},
		Returns:      "MinesBoreholeRecord!",
		ReturnFields: []string{"id", "name"},
	}
	cases := []struct {
		args []string
		want string
	}{
		{[]string{"coordSystem=UTM 35S"}, "coordSystem must be one of [32637 32638 32639]"},
		{[]string{"--coordSystem", "32637"}, "coordSystem is an operation argument; use coordSystem=<value>"},
		{[]string{"--pageSize=50"}, "pageSize is an operation argument; use pageSize=50"},
		{[]string{"--bogus"}, "unknown flag --bogus (flags: --fields, --all, --json)"},
		{[]string{"--fields", "id,bogus"}, "unknown field \"bogus\" for mines.createBorehole (available: id, name)"},
	}
	for _, tc := range cases {
		_, err := parseInvocation(op, tc.args)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%v: err = %v, want containing %q", tc.args, err, tc.want)
		}
	}
	if _, err := parseInvocation(op, []string{"coordSystem=32637", "--fields", "id,name"}); err != nil {
		t.Fatalf("valid invocation failed: %v", err)
	}
	inv, err := parseInvocation(op, []string{"pageSize=50", "--fields", "id", "name", "--json"})
	if err != nil {
		t.Fatalf("space-separated --fields failed: %v", err)
	}
	if !reflect.DeepEqual(inv.fields, []string{"id", "name"}) || !inv.json || inv.values["pageSize"] != 50 {
		t.Fatalf("space-separated invocation = %+v", inv)
	}
	if _, err := parseInvocation(op, []string{"--fields", "--json"}); err == nil {
		t.Fatal("expected --fields missing value error")
	}
}

func TestSplitRejectsShellChaining(t *testing.T) {
	for _, input := range []string{
		"query mines.rocks --json; query mines.minerals --json",
		"query mines.rocks && query mines.minerals",
		"query mines.rocks | head",
		"query mines.rocks\nquery mines.minerals",
	} {
		if _, err := split(input); err == nil {
			t.Errorf("split(%q): expected chaining error", input)
		}
	}
	got, err := split(`run crm.addLead title="a;b|c&d"`)
	if err != nil {
		t.Fatalf("quoted operators should be allowed: %v", err)
	}
	want := []string{"run", "crm.addLead", "title=a;b|c&d"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

type fakeExec struct{ queries []string }

func (f *fakeExec) Exec(_ context.Context, q string, _ map[string]any) (map[string]any, error) {
	f.queries = append(f.queries, q)
	switch {
	case strings.Contains(q, "platformCatalog"):
		return map[string]any{"platformCatalog": []any{map[string]any{
			"app": "crm", "kind": "command", "name": "addLead", "field": "crmAddLead", "operation": "mutation",
			"returns": "CrmLeadRecord!", "returnFields": []any{"id", "title"}, "dynamic": true,
			"args": []any{
				map[string]any{"name": "title", "type": "String!", "required": true},
				map[string]any{"name": "status", "type": "String", "required": false, "values": []any{"open", "won"}, "default": "open"},
				map[string]any{"name": "input", "type": "CrmLeadInput!", "required": false, "inputFields": []any{
					map[string]any{"name": "ownerId", "type": "ID", "required": false, "description": "Lead owner"},
				}},
			},
		}}}, nil
	case strings.Contains(q, "crmAddLead"):
		return map[string]any{"crmAddLead": map[string]any{"id": "1", "title": "Big deal"}}, nil
	}
	return nil, nil
}

func TestRunInvokesThroughExecutor(t *testing.T) {
	ex := &fakeExec{}
	res := Run(context.Background(), ex, `run crm.addLead title="Big deal"`)
	if !res.OK {
		t.Fatalf("output: %s", res.Output)
	}
	if !strings.Contains(res.Output, "Big deal") {
		t.Fatalf("output: %s", res.Output)
	}
	if res := Run(context.Background(), ex, "query crm.addLead"); res.OK {
		t.Fatal("expected kind mismatch error")
	}
	if res := Run(context.Background(), ex, "bogus"); res.OK {
		t.Fatal("expected unknown command error")
	}
}

func TestDescribeShowsAllowedValuesAndDefaults(t *testing.T) {
	res := Run(context.Background(), &fakeExec{}, "describe crm.addLead")
	if !res.OK {
		t.Fatalf("output: %s", res.Output)
	}
	for _, want := range []string{"one of: open, won", "default: open", "required", "id title", "input.ownerId", "Lead owner"} {
		if !strings.Contains(res.Output, want) {
			t.Fatalf("describe output missing %q:\n%s", want, res.Output)
		}
	}
}

func TestManSearchFilterGroupDocs(t *testing.T) {
	for _, topic := range []string{"query", "export", "search", "filter", "group", "open"} {
		res := Run(context.Background(), nil, "man "+topic)
		if !res.OK || res.Output == "" {
			t.Fatalf("man %s failed: %+v", topic, res)
		}
	}
	res := Run(context.Background(), nil, "help")
	for _, want := range []string{"groupBy=", "open <app>", "export <app.list>"} {
		if !strings.Contains(res.Output, want) {
			t.Fatalf("help missing %q:\n%s", want, res.Output)
		}
	}
}

func TestOpenCommandTargets(t *testing.T) {
	action := func(t *testing.T, line string) map[string]any {
		t.Helper()
		res := Run(context.Background(), nil, line)
		if !res.OK {
			t.Fatalf("%s: %s", line, res.Output)
		}
		data, _ := res.Data.(map[string]any)
		act, _ := data["action"].(map[string]any)
		if act == nil || act["type"] != "open" {
			t.Fatalf("%s: action = %#v", line, res.Data)
		}
		return act
	}
	target := func(t *testing.T, act map[string]any) map[string]any {
		t.Helper()
		tgt, _ := act["target"].(map[string]any)
		if tgt == nil {
			t.Fatalf("missing target in %#v", act)
		}
		return tgt
	}

	act := action(t, "open mines")
	if tgt := target(t, act); tgt["kind"] != "app" || tgt["app"] != "mines" || act["newTab"] != false {
		t.Fatalf("app target = %#v", act)
	}
	act = action(t, "open mines BoreholeList --new-tab")
	if tgt := target(t, act); tgt["kind"] != "page" || tgt["page"] != "BoreholeList" || act["newTab"] != true {
		t.Fatalf("page target = %#v", act)
	}
	act = action(t, "open mines.borehole")
	if tgt := target(t, act); tgt["kind"] != "model" || tgt["model"] != "borehole" {
		t.Fatalf("model target = %#v", act)
	}
	act = action(t, "open mines.borehole id=BH/00001 --form=BoreholeForm --new-tab")
	if tgt := target(t, act); tgt["kind"] != "record" || tgt["id"] != "BH/00001" || tgt["form"] != "BoreholeForm" || act["newTab"] != true {
		t.Fatalf("record target = %#v", act)
	}
	act = action(t, "open mines.borehole BH/00002")
	if tgt := target(t, act); tgt["kind"] != "record" || tgt["id"] != "BH/00002" {
		t.Fatalf("positional record target = %#v", act)
	}
	act = action(t, "open mines.borehole --new")
	if tgt := target(t, act); tgt["kind"] != "create" {
		t.Fatalf("create target = %#v", act)
	}
	act = action(t, "open /app/mines/borehole_list")
	if tgt := target(t, act); tgt["kind"] != "path" || tgt["path"] != "/app/mines/borehole_list" {
		t.Fatalf("path target = %#v", act)
	}
	act = action(t, "open mines/borehole_list")
	if tgt := target(t, act); tgt["kind"] != "path" || tgt["path"] != "/app/mines/borehole_list" {
		t.Fatalf("shorthand path target = %#v", act)
	}
	act = action(t, "open . --new-tab")
	if tgt := target(t, act); tgt["kind"] != "current" || act["newTab"] != true {
		t.Fatalf("current target = %#v", act)
	}

	for _, line := range []string{
		"open",
		"open https://example.com",
		"open mines.borehole --form=BoreholeForm",
		"open mines.borehole --new id=1",
		"open mines.borehole id=1 --bogus",
	} {
		if res := Run(context.Background(), nil, line); res.OK {
			t.Errorf("%s: expected error", line)
		}
	}
}

type openCatalogExec struct{}

func (openCatalogExec) Exec(_ context.Context, q string, vars map[string]any) (map[string]any, error) {
	if !strings.Contains(q, "platformCatalog") {
		return nil, nil
	}
	app, _ := vars["app"].(string)
	ops := []any{
		map[string]any{"app": "mines", "kind": "query", "name": "boreholes", "field": "minesBoreholes", "operation": "query", "model": "borehole"},
		map[string]any{"app": "mines", "kind": "query", "name": "samples", "field": "minesSamples", "operation": "query", "model": "sample"},
	}
	if app != "" && app != "mines" {
		return map[string]any{"platformCatalog": []any{}}, nil
	}
	return map[string]any{"platformCatalog": ops}, nil
}

func TestOpenCanonicalizesModelAlias(t *testing.T) {
	ex := openCatalogExec{}
	res := Run(context.Background(), ex, "open mines.boreholes id=rec1")
	if !res.OK {
		t.Fatalf("open failed: %s", res.Output)
	}
	data, _ := res.Data.(map[string]any)
	act, _ := data["action"].(map[string]any)
	tgt, _ := act["target"].(map[string]any)
	if tgt["kind"] != "record" || tgt["model"] != "borehole" || tgt["id"] != "rec1" {
		t.Fatalf("action target = %#v", tgt)
	}
	res = Run(context.Background(), ex, "open mines.boreholes")
	if !res.OK {
		t.Fatalf("open list failed: %s", res.Output)
	}
	data, _ = res.Data.(map[string]any)
	act, _ = data["action"].(map[string]any)
	tgt, _ = act["target"].(map[string]any)
	if tgt["kind"] != "model" || tgt["model"] != "borehole" {
		t.Fatalf("list target = %#v", tgt)
	}
	res = Run(context.Background(), ex, "open mines.nope id=1")
	if res.OK || !strings.Contains(res.Output, `unknown model "nope"`) || !strings.Contains(res.Output, "borehole") {
		t.Fatalf("unknown model result = %+v", res)
	}
}

func TestUnknownOperationSuggestsSimilar(t *testing.T) {
	res := Run(context.Background(), openCatalogExec{}, "describe mines.boreholeList")
	if res.OK {
		t.Fatal("expected unknown operation")
	}
	for _, want := range []string{"unknown operation", "did you mean", "mines.boreholes"} {
		if !strings.Contains(res.Output, want) {
			t.Fatalf("unknown operation output missing %q:\n%s", want, res.Output)
		}
	}
}

type fieldOwnerExec struct{}

func (fieldOwnerExec) Exec(_ context.Context, q string, _ map[string]any) (map[string]any, error) {
	if !strings.Contains(q, "platformCatalog") {
		return nil, nil
	}
	return map[string]any{"platformCatalog": []any{
		map[string]any{
			"app": "mines", "kind": "query", "name": "boreholes", "field": "minesBoreholes",
			"operation": "query", "model": "borehole", "returns": "[MinesBoreholeRecord!]!",
			"returnFields": []any{"id", "code", "name"},
		},
		map[string]any{
			"app": "mines", "kind": "query", "name": "drillings", "field": "minesDrillings",
			"operation": "query", "model": "drilling", "returns": "[MinesDrillingRecord!]!",
			"returnFields": []any{"id", "name", "equipment"},
		},
	}}, nil
}

func TestUnknownFieldHintsOwningModel(t *testing.T) {
	res := Run(context.Background(), fieldOwnerExec{}, "query mines.boreholes --fields id,equipment")
	if res.OK {
		t.Fatal("expected unknown field error")
	}
	for _, want := range []string{
		`unknown field "equipment" for mines.boreholes`,
		`belongs to model mines.drilling`,
		`query mines.drillings`,
	} {
		if !strings.Contains(res.Output, want) {
			t.Fatalf("unknown field output missing %q:\n%s", want, res.Output)
		}
	}
	typo := Run(context.Background(), fieldOwnerExec{}, "query mines.boreholes --fields cod")
	if typo.OK || !strings.Contains(typo.Output, `did you mean "code"`) {
		t.Fatalf("typo output = %+v, want closest available field suggestion", typo)
	}
}

type exportExec struct{}

func (exportExec) Exec(_ context.Context, q string, _ map[string]any) (map[string]any, error) {
	if strings.Contains(q, "platformCatalog") {
		return map[string]any{"platformCatalog": []any{
			map[string]any{
				"app": "mines", "kind": "query", "name": "boreholes", "field": "minesBoreholes",
				"operation": "query", "model": "borehole",
				"returns": "[MinesBoreholeRecord!]!", "returnFields": []any{"id", "name", "notes", "state"},
			},
			map[string]any{
				"app": "mines", "kind": "query", "name": "boreholesCount", "field": "minesBoreholesCount",
				"operation": "query", "returns": "Int!", "returnFields": []any{},
			},
		}}, nil
	}
	if strings.Contains(q, "minesBoreholesCount") {
		return map[string]any{"minesBoreholesCount": 2}, nil
	}
	if strings.Contains(q, "minesBoreholes") {
		return map[string]any{"minesBoreholes": []any{
			map[string]any{"id": "1", "name": "BH0024", "notes": "Infill hole, resource conversion", "state": "draft"},
			map[string]any{"id": "2", "name": "BH0025", "notes": "quote \"x\"\nnext", "state": "submitted"},
		}}, nil
	}
	return nil, nil
}

func TestExportCSVAndJSON(t *testing.T) {
	ex := exportExec{}
	res := Run(context.Background(), ex, "export mines.boreholes --fields name,notes,state")
	if !res.OK {
		t.Fatalf("export csv failed: %s", res.Output)
	}
	csv := strings.TrimPrefix(res.Output, "\uFEFF")
	if !strings.HasPrefix(csv, "name,notes,state\r\n") {
		t.Fatalf("csv header = %q", csv)
	}
	if !strings.Contains(csv, `BH0024,"Infill hole, resource conversion",draft`) {
		t.Fatalf("csv row not quoted: %q", csv)
	}
	if !strings.Contains(csv, `BH0025,"quote ""x""`+"\n"+`next",submitted`) {
		t.Fatalf("csv newline/quote escaping = %q", csv)
	}
	data, _ := res.Data.(map[string]any)
	act, _ := data["action"].(map[string]any)
	if act["type"] != "download" || act["format"] != "csv" || act["filename"] != "mines.borehole.csv" {
		t.Fatalf("download action = %#v", act)
	}
	if act["content"] != res.Output {
		t.Fatal("download content != output")
	}

	res = Run(context.Background(), ex, "export mines.boreholes --fields name,state --format json")
	if !res.OK {
		t.Fatalf("export json failed: %s", res.Output)
	}
	body := strings.TrimPrefix(res.Output, "\uFEFF")
	if !strings.Contains(body, `"name": "BH0024"`) || !strings.Contains(body, `"state": "draft"`) {
		t.Fatalf("json body = %q", body)
	}
	data, _ = res.Data.(map[string]any)
	act, _ = data["action"].(map[string]any)
	if act["format"] != "json" || act["filename"] != "mines.borehole.json" {
		t.Fatalf("json download action = %#v", act)
	}

	res = Run(context.Background(), ex, "export mines.boreholes --fields name --json")
	if !res.OK || !strings.Contains(res.Output, `"name": "BH0024"`) {
		t.Fatalf("--json export = %+v", res)
	}

	for _, line := range []string{
		"export",
		"export mines.boreholes --format xml",
		"export mines.boreholesCount",
	} {
		if res := Run(context.Background(), ex, line); res.OK {
			t.Errorf("%s: expected error", line)
		}
	}
}

func TestParseInvocationRejectsOutOfRangeValues(t *testing.T) {
	minDip, maxDip := 0, 90
	op := operation{
		App: "mines", Kind: "command", Name: "createBorehole",
		Args: []opArg{{Name: "dip", Type: "Float", Min: &minDip, Max: &maxDip}},
	}
	if _, err := parseInvocation(op, []string{"dip=60"}); err != nil {
		t.Fatalf("valid dip rejected: %v", err)
	}
	for _, raw := range []string{"dip=-15", "dip=120"} {
		if _, err := parseInvocation(op, []string{raw}); err == nil || !strings.Contains(err.Error(), "dip must be") {
			t.Fatalf("parseInvocation(%q) err = %v, want range error", raw, err)
		}
	}
	if details := argDetails(op.Args[0]); !strings.Contains(details, "range: 0..90") {
		t.Fatalf("argDetails missing range: %q", details)
	}
}
