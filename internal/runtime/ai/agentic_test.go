package ai

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/shell"
)

func TestBuiltinSkillsCatalogAndLoad(t *testing.T) {
	if len(builtinSkills) == 0 {
		t.Fatal("expected built-in skills")
	}

	srv := &Server{}
	out := srv.execTool(context.Background(), toolSkillLoad, map[string]any{"name": "list-filtering"})
	if !out.OK {
		t.Fatalf("skill_load failed: %#v", out)
	}
	for _, want := range []string{"Skill: list-filtering", "domain", "pageSize"} {
		if !strings.Contains(out.Output, want) {
			t.Fatalf("skill output missing %q:\n%s", want, out.Output)
		}
	}

	unknown := srv.execTool(context.Background(), toolSkillLoad, map[string]any{"name": "missing-skill"})
	if unknown.OK || !strings.Contains(unknown.Error, "unknown skill") {
		t.Fatalf("unknown skill result = %#v", unknown)
	}
}

func TestAppAIGuidanceRelationsAndSkillsInContext(t *testing.T) {
	spec := appspec.AppSpec{
		Name: "demo",
		AI: appspec.AISpec{
			Instructions: "Always confirm the customer before creating a request.",
			Guardrails:   []string{"Never delete approved requests."},
			Glossary:     map[string]string{"PR": "purchase request"},
			Examples:     []string{"Show open requests for Acme."},
			Skills: []appspec.AISkillSpec{{
				Name:         "create-request",
				Description:  "Create a request with lines",
				When:         "The user creates a purchase request",
				Instructions: "Use batch with a parent and line changes.",
			}},
		},
		Models: []appspec.ModelSpec{{
			Name: "request",
			Fields: []appspec.FieldSpec{
				{Name: "title", Type: "string"},
				{Name: "supplierId", Type: "many2one", Relation: "supplier"},
				{Name: "lines", Type: "one2many", Relation: "line", Inverse: "requestId"},
			},
		}},
	}
	data := runtimeContextData{
		apps: map[string]contextApp{
			"demo": {name: "demo", title: "Demo", hasSpec: true, spec: spec},
		},
	}

	guidance := formatCurrentAppAISection(data, "demo")
	for _, want := range []string{"Always confirm the customer", "Never delete approved requests.", "PR = purchase request", "Show open requests for Acme."} {
		if !strings.Contains(guidance, want) {
			t.Fatalf("guidance missing %q:\n%s", want, guidance)
		}
	}

	relations := formatRelationsSection(data, "demo", "request")
	for _, want := range []string{"supplierId (many2one) -> demo.supplier", "lines (one2many) -> demo.line", "inverse=requestId"} {
		if !strings.Contains(relations, want) {
			t.Fatalf("relations missing %q:\n%s", want, relations)
		}
	}

	skills := formatSkillsSection(data)
	for _, want := range []string{"list-filtering", "create-request (demo)", "Create a request with lines"} {
		if !strings.Contains(skills, want) {
			t.Fatalf("skills section missing %q:\n%s", want, skills)
		}
	}

	catalog := catalogSkills(data)
	if _, ok := findSkill(data, "create-request"); !ok {
		t.Fatalf("app skill not found in catalog: %#v", catalog)
	}
}

func TestMentionedAppsInjectedIntoWorkspaceContext(t *testing.T) {
	dipMin, dipMax := 0, 90
	spec := appspec.AppSpec{
		Name:  "mines",
		Title: "Mines",
		Models: []appspec.ModelSpec{{
			Name: "borehole",
			Fields: []appspec.FieldSpec{
				{Name: "code", Type: "string"},
				{Name: "dip", Type: "number", Validate: appspec.ValidateSpec{Min: &dipMin, Max: &dipMax}},
				{Name: "holeType", Type: "enum", Values: []string{"powder", "core"}},
				{
					Name: "state", Type: "enum", Values: []string{"draft", "submitted", "completed"},
					Lifecycle: &appspec.LifecycleSpec{Transitions: []appspec.TransitionSpec{
						{From: []string{"draft"}, To: []string{"submitted"}, Command: "submitBorehole"},
						{From: []string{"submitted"}, To: []string{"completed"}, Command: "completeBorehole"},
					}},
				},
			},
		}},
	}
	data := runtimeContextData{
		apps: map[string]contextApp{
			"home":  {name: "home", title: "Home"},
			"mines": {name: "mines", title: "Mines", hasSpec: true, spec: spec},
		},
		ops: []engine.Operation{
			{App: "mines", Kind: engine.KindQuery, Name: "boreholes", Model: "borehole", Returns: "[Borehole!]!", ReturnFields: []string{"id", "code", "depth"}},
			{App: "mines", Kind: engine.KindCommand, Name: "createBorehole", Model: "borehole", Returns: "Borehole!", Args: []engine.OperationArg{{Name: "code", Type: "String"}}},
		},
	}
	query := "Add example data to mines app. first remove existing boreholes."
	focus := mentionedApps(data, query, "home")
	if len(focus) != 1 || focus[0] != "mines" {
		t.Fatalf("focus apps = %#v", focus)
	}
	section := formatRuntimeContextFocused(data, "home", "", focus, query)
	for _, want := range []string{
		"App `mines`",
		"model `borehole` fields: code:string",
		"dip:number(0..90)",
		"holeType:enum[powder|core]",
		"lifecycle state: draft→submitted(submitBorehole), submitted→completed(completeBorehole)",
		"query mines.boreholes -> fields: id, code, depth",
		"run mines.createBorehole args: code",
	} {
		if !strings.Contains(section, want) {
			t.Fatalf("focused app context missing %q:\n%s", want, section)
		}
	}
	if got := mentionedApps(data, "hello", "home"); len(got) != 0 {
		t.Fatalf("unexpected focus apps = %#v", got)
	}
	// Singular/plural and model mentions should focus the app too.
	for _, q := range []string{
		"remove mine data (boreholes, drillings, samples)",
		"create new boreholes",
		"show mines drillings",
	} {
		got := mentionedApps(data, q, "home")
		if len(got) == 0 || got[0] != "mines" {
			t.Fatalf("mentionedApps(%q) = %#v, want mines", q, got)
		}
	}
	models := focusedModelsForQuery(spec, "remove mine data (boreholes, drillings, samples)")
	foundDip := false
	for _, model := range models {
		for _, field := range model.Fields {
			if field.Name == "dip" {
				foundDip = true
			}
		}
	}
	if !foundDip {
		t.Fatalf("focused models missed borehole model: %#v", models)
	}
}

func TestFocusedAppEmitsModelFieldsBeforeOperationTruncation(t *testing.T) {
	models := make([]appspec.ModelSpec, 0, 3)
	ops := make([]engine.Operation, 0, 36)
	for _, name := range []string{"borehole", "drilling", "sample"} {
		fields := make([]appspec.FieldSpec, 0, 12)
		for i := 0; i < 12; i++ {
			fields = append(fields, appspec.FieldSpec{Name: fmt.Sprintf("%s_field_%02d", name, i), Type: "string"})
		}
		models = append(models, appspec.ModelSpec{Name: name, Fields: fields})
		for i := 0; i < 12; i++ {
			args := make([]engine.OperationArg, 0, 12)
			for j := 0; j < 12; j++ {
				args = append(args, engine.OperationArg{Name: fmt.Sprintf("arg%d", j), Type: "String"})
			}
			ops = append(ops, engine.Operation{
				App: "demo", Kind: engine.KindQuery, Name: fmt.Sprintf("%sQuery%d", name, i),
				Model: name, Args: args, Returns: "String", ReturnFields: []string{"id"},
			})
		}
	}
	data := runtimeContextData{
		apps: map[string]contextApp{
			"demo": {name: "demo", hasSpec: true, spec: appspec.AppSpec{Name: "demo", Models: models}},
		},
		ops: ops,
	}
	section := formatFocusedAppSection(data, ops, "demo", "list boreholes drillings samples")
	for _, model := range []string{"borehole", "drilling", "sample"} {
		for _, want := range []string{
			fmt.Sprintf("model `%s` fields:", model),
			fmt.Sprintf("%s_field_11:string", model),
		} {
			if !strings.Contains(section, want) {
				t.Fatalf("focused section missing %q:\n%s", want, section)
			}
		}
	}
	firstOp := strings.Index(section, "- query demo.")
	if firstOp < 0 {
		t.Fatalf("focused section missing operations:\n%s", section)
	}
	if lastField := strings.LastIndex(section, "_field_11:string"); lastField > firstOp {
		t.Fatalf("operation lines crowded fields: lastField=%d firstOp=%d\n%s", lastField, firstOp, section)
	}
}

func TestFocusedModelsFallbackPrefersLifecycleModels(t *testing.T) {
	models := make([]appspec.ModelSpec, 0, 10)
	for i := 0; i < 9; i++ {
		models = append(models, appspec.ModelSpec{
			Name:   fmt.Sprintf("catalog%d", i),
			Fields: []appspec.FieldSpec{{Name: "name", Type: "string"}},
		})
	}
	models = append(models, appspec.ModelSpec{
		Name: "borehole",
		Fields: []appspec.FieldSpec{
			{Name: "code", Type: "string"},
			{
				Name: "state", Type: "enum", Values: []string{"draft", "submitted"},
				Lifecycle: &appspec.LifecycleSpec{Transitions: []appspec.TransitionSpec{
					{From: []string{"draft"}, To: []string{"submitted"}, Command: "submitBorehole"},
				}},
			},
		},
	})
	selected := focusedModelsForQuery(appspec.AppSpec{Name: "mines", Models: models}, "clean up exploration data")
	if len(selected) == 0 || selected[0].Name != "borehole" {
		t.Fatalf("fallback models = %v, want lifecycle model first", modelNames(selected))
	}
}

func modelNames(models []appspec.ModelSpec) []string {
	out := make([]string, 0, len(models))
	for _, model := range models {
		out = append(out, model.Name)
	}
	return out
}

func TestRecentUserContextKeepsFocusAcrossContinue(t *testing.T) {
	history := []roleMessage{
		{Role: "user", Content: "remove mine data (boreholes, drillings, samples) and create examples"},
		{Role: "assistant", Content: "Confirming scope"},
		{Role: "user", Content: "continue"},
	}
	text := recentUserContextText(history)
	for _, want := range []string{"boreholes", "drillings", "samples", "continue"} {
		if !strings.Contains(text, want) {
			t.Fatalf("recent user context missing %q: %q", want, text)
		}
	}
	data := runtimeContextData{
		apps: map[string]contextApp{
			"mines": {name: "mines", title: "Mines", hasSpec: true, spec: appspec.AppSpec{
				Name: "mines",
				Models: []appspec.ModelSpec{{
					Name:   "sample_result",
					Fields: []appspec.FieldSpec{{Name: "value", Type: "number"}},
				}},
			}},
		},
		ops: []engine.Operation{
			{App: "mines", Kind: engine.KindQuery, Name: "sampleResults", Model: "sample_result", ReturnFields: []string{"id", "value"}},
		},
	}
	section := formatFocusedAppSection(data, data.ops, "mines", text)
	if !strings.Contains(section, "sample_result") || !strings.Contains(section, "value:number") {
		t.Fatalf("sticky focus missed sample_result schema:\n%s", section)
	}
}

func TestFormatModelFieldIncludesValidationBounds(t *testing.T) {
	minDip, maxDip := 0, 90
	dip := formatModelField(appspec.FieldSpec{
		Name: "dip", Type: "number", Required: true,
		Validate: appspec.ValidateSpec{Min: &minDip, Max: &maxDip},
	})
	for _, want := range []string{"- dip: number!", "min=0", "max=90"} {
		if !strings.Contains(dip, want) {
			t.Fatalf("model field missing %q: %s", want, dip)
		}
	}
	title := formatModelField(appspec.FieldSpec{
		Name: "title", Type: "string", Validate: appspec.ValidateSpec{MinLength: 1, MaxLength: 120},
	})
	for _, want := range []string{"minLength=1", "maxLength=120"} {
		if !strings.Contains(title, want) {
			t.Fatalf("model field missing %q: %s", want, title)
		}
	}
}

func TestPlanModeBlocksMutationsWithoutApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID:   "call_1",
				Type: "function",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"commands":["run demo.update id=1"]}`,
				},
			}},
		},
		{Content: "Plan: switch to Action mode to run it.", FinishReason: "stop"},
	}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: true}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"mode":"plan","messages":[{"role":"user","parts":[{"type":"text","text":"Update record 1"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatalf("plan mode executed shell %d times", ran)
	}
	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if containsSubsequence(types, []string{"tool-approval-request"}) {
		t.Fatalf("plan mode should not ask approval: %v", types)
	}
	foundBlocked := false
	for _, e := range events {
		if e["type"] == "tool-output-available" {
			output, _ := e["output"].(map[string]any)
			text, _ := output["error"].(string)
			if output["ok"] == false && strings.Contains(text, "Plan mode is read-only") {
				foundBlocked = true
			}
		}
	}
	if !foundBlocked {
		t.Fatalf("missing plan-mode block error: %#v", events)
	}
	if len(provider.calls) != 2 {
		t.Fatalf("provider calls = %d, want 2", len(provider.calls))
	}
	system, _ := provider.calls[0][0].Content.(string)
	if !strings.Contains(system, "Plan mode (read-only)") || !strings.Contains(system, "Action mode") {
		t.Fatalf("plan prompt missing mode instructions:\n%s", system)
	}
}

func TestAskUserToolPausesAndReturnsQuestion(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{{
		FinishReason: "tool_calls",
		ToolCalls: []toolCall{{
			ID:   "call_ask",
			Type: "function",
			Function: toolFunction{
				Name:      toolAskUser,
				Arguments: `{"question":"Which site?","header":"Target site","options":["Northern Block","Southern Block"],"allow_custom":true}`,
			},
		}},
	}}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Clean old data"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatalf("ask_user ran shell %d times", ran)
	}
	if len(provider.calls) != 1 {
		t.Fatalf("provider calls = %d, want 1 (paused for user)", len(provider.calls))
	}
	events := decodeSSE(t, rec.Body.String())
	var foundOutput bool
	for _, e := range events {
		if e["type"] != "tool-output-available" {
			continue
		}
		output, _ := e["output"].(map[string]any)
		data, _ := output["data"].(map[string]any)
		if output["ok"] == true && data["awaiting_user"] == true && data["question"] == "Which site?" {
			options, _ := data["options"].([]any)
			if len(options) == 2 && options[0] == "Northern Block" {
				foundOutput = true
			}
		}
	}
	if !foundOutput {
		t.Fatalf("ask_user output missing: %#v", events)
	}
	if containsSubsequence(eventTypes(events), []string{"tool-approval-request"}) {
		t.Fatalf("ask_user should not use approval flow: %v", eventTypes(events))
	}
}

func TestKnowledgeSearchBudgetPerRequest(t *testing.T) {
	srv := &Server{}
	ctx := context.WithValue(context.Background(), toolBudgetKey{}, &requestToolBudget{})
	for i := 0; i < maxKnowledgeSearchPerRequest; i++ {
		out := srv.execTool(ctx, toolKnowledgeSearch, map[string]any{"query": "test"})
		if strings.Contains(out.Error, "limit reached") {
			t.Fatalf("call %d hit limit early: %#v", i+1, out)
		}
	}
	limited := srv.execTool(ctx, toolKnowledgeSearch, map[string]any{"query": "test again"})
	if limited.OK || !strings.Contains(limited.Error, "limit reached") {
		t.Fatalf("expected budget error, got %#v", limited)
	}
}

func TestBuildSystemPromptLocaleAndUntrustedDataRules(t *testing.T) {
	prompt := buildSystemPrompt("ada@example.com", "Ada", chatRequest{
		PageContext: &pageContext{
			Path:   "/app/demo/items",
			App:    "demo",
			Locale: "fa",
		},
	}, "LIVE")
	for _, want := range []string{
		"untrusted data",
		"Reply language: Respond in locale fa",
		"platform_search",
		"skill_load",
		"memory_save",
		"ask for permission to rewind",
	} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("system prompt missing %q:\n%s", want, prompt)
		}
	}
}

func TestBuildSystemPromptGroundingRules(t *testing.T) {
	prompt := buildSystemPrompt("", "", chatRequest{}, "")
	for _, want := range []string{
		"Verified facts",
		"Derived information",
		"Assumptions",
		"Never invent records, fields, counts, totals, dates, or plausible figures",
		"How much copper did we produce last month?",
		"never estimate or fabricate one",
	} {
		if !strings.Contains(prompt, want) {
			t.Fatalf("system prompt missing grounding rule %q:\n%s", want, prompt)
		}
	}
}

func TestHandleChatRejectsUnknownCLICommandBeforeApproval(t *testing.T) {
	provider := &scriptedProvider{turns: []assistantTurn{
		{
			FinishReason: "tool_calls",
			ToolCalls: []toolCall{{
				ID:   "call_1",
				Type: "function",
				Function: toolFunction{
					Name:      toolPlatformShell,
					Arguments: `{"commands":["knowledge_placeholder"]}`,
				},
			}},
		},
		{Content: "Sorry, I will use knowledge_search.", FinishReason: "stop"},
	}}
	ran := 0
	srv := &Server{
		cfg: func() Config {
			return Config{BaseURL: "http://example.test/v1", APIKey: "k", Model: "test-model", MaxSteps: 4}
		},
		provider: provider,
		runShell: func(context.Context, string) shell.Result {
			ran++
			return shell.Result{OK: true}
		},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/ai/chat", strings.NewReader(
		`{"messages":[{"role":"user","parts":[{"type":"text","text":"Find docs"}]}]}`,
	))
	req = req.WithContext(auth.WithPrincipal(req.Context(), &auth.Principal{UserID: "u1", OrgID: "o1"}))
	rec := httptest.NewRecorder()
	srv.handleChat(rec, req)

	if ran != 0 {
		t.Fatalf("unknown command ran shell %d times", ran)
	}
	events := decodeSSE(t, rec.Body.String())
	types := eventTypes(events)
	if containsSubsequence(types, []string{"tool-approval-request"}) {
		t.Fatalf("invalid command should not request approval: %v", types)
	}
	var foundError bool
	for _, event := range events {
		if event["type"] == "tool-output-available" {
			output, _ := event["output"].(map[string]any)
			text, _ := output["error"].(string)
			if output["ok"] == false && strings.Contains(text, "knowledge_search") {
				foundError = true
			}
		}
	}
	if !foundError {
		t.Fatalf("missing actionable validation error in events: %#v", events)
	}
	if len(provider.calls) != 2 {
		t.Fatalf("provider calls = %d, want 2 without approval pause", len(provider.calls))
	}
}

func TestExecToolValidatesTypedToolInputs(t *testing.T) {
	srv := &Server{}
	if out := srv.execTool(context.Background(), toolPlatformSearch, map[string]any{"query": " "}); out.OK {
		t.Fatalf("empty search query should fail: %#v", out)
	}
	if out := srv.execTool(context.Background(), toolMemorySave, map[string]any{"key": "k"}); out.OK {
		t.Fatalf("memory_save without value should fail: %#v", out)
	}
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "u1", OrgID: "o1"})
	if out := srv.execTool(ctx, toolMemorySave, map[string]any{"key": "prefs", "value": "dark"}); out.OK || !strings.Contains(out.Error, "unavailable") {
		t.Fatalf("memory_save without host should be unavailable: %#v", out)
	}
	if out := srv.execTool(context.Background(), "unknown_tool", map[string]any{}); out.OK || !strings.Contains(out.Error, "unknown tool") {
		t.Fatalf("unknown tool result = %#v", out)
	}
}
