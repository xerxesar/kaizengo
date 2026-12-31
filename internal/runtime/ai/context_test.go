package ai

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/shell"
)

func TestFormatOperationLineIncludesArgValuesAndFields(t *testing.T) {
	line := formatOperationLine(engine.Operation{
		App:          "demo",
		Kind:         engine.KindQuery,
		Name:         "items",
		Returns:      "[DemoItem!]!",
		ReturnFields: []string{"id", "title"},
		Description:  "List items.",
		Args: []engine.OperationArg{
			{Name: "q", Type: "String"},
			{Name: "status", Type: "String", Values: []string{"open", "closed"}},
			{Name: "id", Type: "ID!", Required: true},
			{Name: "input", Type: "DemoInput", InputFields: []engine.OperationInputField{
				{Name: "model", Type: "String!", Required: true},
				{Name: "limit", Type: "Int", Default: "10"},
			}},
		},
	})

	for _, want := range []string{
		"query demo.items",
		"q:String",
		"status:String [open|closed]",
		"id:ID!",
		"input:DemoInput {model:String!, limit:Int=10}",
		"-> [DemoItem!]!",
		"fields: {id, title}",
		"List items.",
	} {
		if !strings.Contains(line, want) {
			t.Errorf("operation line missing %q:\n%s", want, line)
		}
	}
}

func TestFocusedContextListsGroupableFieldsPerModel(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{
				{Name: "code", Type: appspec.TypeString},
				{Name: "state", Type: appspec.TypeEnum, Values: []string{"draft", "submitted"}},
				{Name: "sampleIds", Type: appspec.TypeOne2Many, Relation: "sample"},
			},
		}},
	}
	data := runtimeContextData{
		apps: map[string]contextApp{"mines": {name: "mines", hasSpec: true, spec: spec}},
	}
	ops := []engine.Operation{{App: "mines", Kind: engine.KindQuery, Name: "boreholes", Model: "borehole"}}
	section := formatFocusedAppSection(data, ops, "mines", "boreholes")
	if !strings.Contains(section, "groupBy/orderBy fields: code, state") {
		t.Fatalf("focused model context missing groupable fields:\n%s", section)
	}
	if strings.Contains(section, "groupBy/orderBy fields: code, state, sampleIds") {
		t.Fatalf("non-column one2many should not be groupable:\n%s", section)
	}
}

func TestFormatModelFieldIncludesValuesRelationAndFlags(t *testing.T) {
	enumLine := formatModelField(appspec.FieldSpec{
		Name: "status", Type: "enum", Required: true,
		Values: []string{"open", "closed"}, Default: "open",
		Readonly: true, Unique: true,
	})
	for _, want := range []string{"- status: enum!", "values: open|closed", "default=open", "readonly", "unique"} {
		if !strings.Contains(enumLine, want) {
			t.Errorf("enum field line missing %q: %s", want, enumLine)
		}
	}

	relationLine := formatModelField(appspec.FieldSpec{
		Name: "itemId", Type: "many2one", Required: true, Relation: "demo.item",
	})
	for _, want := range []string{"- itemId: many2one!", "relation: demo.item"} {
		if !strings.Contains(relationLine, want) {
			t.Errorf("relation field line missing %q: %s", want, relationLine)
		}
	}
}

func TestFormatCurrentAppPrioritizesCurrentModel(t *testing.T) {
	data := runtimeContextData{
		apps: map[string]contextApp{
			"demo": {name: "demo", title: "Demo", hasSpec: true},
		},
	}
	ops := []engine.Operation{
		{App: "demo", Kind: engine.KindQuery, Name: "other", Returns: "[Other!]!"},
		{App: "demo", Kind: engine.KindCommand, Name: "updateItem", Model: "item", Returns: "Item!"},
		{App: "demo", Kind: engine.KindQuery, Name: "getItem", Model: "item", Returns: "Item!"},
	}
	section := formatCurrentAppSection(data, ops, "demo", "item")
	itemQuery := strings.Index(section, "query demo.getItem")
	itemCommand := strings.Index(section, "run demo.updateItem")
	other := strings.Index(section, "query demo.other")
	if itemQuery < 0 || itemCommand < 0 || other < 0 {
		t.Fatalf("missing operations in section:\n%s", section)
	}
	if itemQuery > other || itemCommand > other {
		t.Fatalf("current-model operations should be prioritized:\n%s", section)
	}
}

func TestFormatMenusSectionFlattensNestedMenus(t *testing.T) {
	menus := []views.Menu{
		{
			ID: "group", Label: "Records",
			Children: []views.Menu{
				{ID: "items", Label: "Items", Route: "items", View: "ItemList", Model: "item"},
			},
		},
	}
	section := formatMenusSection(menus, "demo")
	for _, want := range []string{"open demo <page>", "Items -> page=items", "view=ItemList", "model=item"} {
		if !strings.Contains(section, want) {
			t.Errorf("menus section missing %q:\n%s", want, section)
		}
	}
}

func TestResolveCurrentModelFromViewSpec(t *testing.T) {
	data := runtimeContextData{
		apps: map[string]contextApp{
			"demo": {
				name: "demo", hasSpec: true,
				spec: appspec.AppSpec{
					Name: "demo",
					Views: []appspec.ViewSpec{{
						Name: "ItemList",
						Components: []appspec.ViewComponentSpec{
							{ID: "items", Kind: "collection", Model: "item"},
						},
					}},
				},
			},
		},
	}
	if got := resolveCurrentModel(data, "demo", &pageContext{App: "demo", View: "ItemList"}); got != "item" {
		t.Fatalf("resolved model = %q, want item", got)
	}
	if got := resolveCurrentModel(data, "demo", &pageContext{App: "demo", Model: "explicit", View: "ItemList"}); got != "explicit" {
		t.Fatalf("explicit model = %q, want explicit", got)
	}
}

func TestBuildRuntimeContextWithoutHostStillProvidesCommands(t *testing.T) {
	out := buildRuntimeContext(context.Background(), nil, &pageContext{App: "demo", Model: "item"})
	if !strings.Contains(out, "Runtime CLI commands") {
		t.Fatalf("missing CLI commands:\n%s", out)
	}
	if !strings.Contains(out, "query") || !strings.Contains(out, "describe <app.op>") {
		t.Fatalf("missing command usage:\n%s", out)
	}
	if len(out) > maxRuntimeContextChars {
		t.Fatalf("runtime context length = %d, max = %d", len(out), maxRuntimeContextChars)
	}
}

func TestFormatAppsSectionListsOperations(t *testing.T) {
	data := runtimeContextData{
		apps: map[string]contextApp{
			"demo":  {name: "demo", title: "Demo", route: "/app/demo", summary: "Demo app"},
			"other": {name: "other", title: "Other", route: "/app/other"},
		},
	}
	opsByApp := map[string][]engine.Operation{
		"demo": {
			{App: "demo", Kind: engine.KindQuery, Name: "items"},
			{App: "demo", Kind: engine.KindCommand, Name: "createItem"},
		},
	}
	section := formatAppsSection(data, opsByApp, "demo")
	for _, want := range []string{"- demo (Demo) at /app/demo — Demo app; queries: items; commands: createItem", "- other (Other) at /app/other"} {
		if !strings.Contains(section, want) {
			t.Errorf("apps section missing %q:\n%s", want, section)
		}
	}
	if strings.Index(section, "- demo") > strings.Index(section, "- other") {
		t.Fatalf("current app should be listed first:\n%s", section)
	}
}

func TestHandleChatInjectsLiveWorkspaceContext(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{Content: "ok", FinishReason: "stop"}}}
	var gotPC *pageContext
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 2}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result { return shell.Result{} },
		buildContext: func(_ context.Context, pc *pageContext) string {
			gotPC = pc
			return "LIVE_CONTEXT_SENTINEL"
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(`{
		"messages":[{"role":"user","parts":[{"type":"text","text":"Where am I?"}]}],
		"pageContext":{"path":"/app/demo/items","app":"demo","model":"item","recordId":"r1"}
	}`))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", rec.Code, rec.Body.String())
	}
	if gotPC == nil || gotPC.App != "demo" || gotPC.Model != "item" || gotPC.RecordID != "r1" {
		t.Fatalf("page context = %+v", gotPC)
	}
	if len(provider.calls) != 1 || len(provider.calls[0]) == 0 {
		t.Fatalf("provider calls = %#v", provider.calls)
	}
	system, _ := provider.calls[0][0].Content.(string)
	if !strings.Contains(system, "LIVE_CONTEXT_SENTINEL") || !strings.Contains(system, "Path: /app/demo/items") {
		t.Fatalf("system prompt missing live context or page context:\n%s", system)
	}
}
