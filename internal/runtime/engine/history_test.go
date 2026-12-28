package engine

import (
	"context"
	"log/slog"
	"reflect"
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/host/auth"
	"kaizengo/internal/host/module"
	"kaizengo/internal/platform/history"

	"github.com/go-chi/chi/v5"
)

func historyTestModel() appspec.ModelSpec {
	return appspec.ModelSpec{
		Name: "example",
		Fields: []appspec.FieldSpec{
			{Name: "name", Type: "string"},
			{Name: "note", Type: "text"},
			{Name: "active", Type: "bool"},
			{Name: "labels", Type: "many2many"},
			{Name: "derived", Type: "string", Compute: `name + "!"`},
			{Name: "children", Type: "one2many"},
		},
	}
}

func boolFlag(value bool) *bool {
	return &value
}

func TestHistoryFieldDisableSkipsChanges(t *testing.T) {
	model := historyTestModel()
	model.Fields = append(model.Fields, appspec.FieldSpec{
		Name: "secret", Type: "string", History: boolFlag(false),
	})
	rec := Record{"name": "Alpha", "secret": "hidden"}
	changes := historyCreateChanges(model, rec)
	if len(changes) != 1 || changes[0].Field != "name" {
		t.Fatalf("disabled field leaked into create history: %+v", changes)
	}
	before := Record{"name": "Alpha", "secret": "old"}
	after := Record{"name": "Alpha", "secret": "new"}
	if diff := historyUpdateChanges(model, before, after); len(diff) != 0 {
		t.Fatalf("disabled field leaked into update history: %+v", diff)
	}
}

func TestModelHistoryEnabledDefaultAndDisable(t *testing.T) {
	if !(appspec.ModelSpec{}).HistoryEnabled() {
		t.Fatal("models should track history by default")
	}
	if (appspec.ModelSpec{History: boolFlag(false)}).HistoryEnabled() {
		t.Fatal("history: false should disable model tracking")
	}
	if !(appspec.FieldSpec{}).HistoryEnabled() {
		t.Fatal("fields should track history by default")
	}
	if (appspec.FieldSpec{History: boolFlag(false)}).HistoryEnabled() {
		t.Fatal("history: false should disable field tracking")
	}
}

func relatedHistorySpec() appspec.AppSpec {
	return appspec.AppSpec{
		Name: "procure",
		Models: []appspec.ModelSpec{
			{
				Name: "purchase_request",
				Fields: []appspec.FieldSpec{
					{Name: "lines", Type: "one2many", Relation: "purchase_request_line", Inverse: "requestId"},
				},
			},
			{
				Name: "purchase_request_line",
				Fields: []appspec.FieldSpec{
					{Name: "requestId", Type: "many2one", Relation: "purchase_request"},
					{Name: "quantity", Type: "int"},
					{Name: "description", Type: "string"},
				},
			},
		},
	}
}

func TestRelatedParentHistoryEntriesRecordOneLevel(t *testing.T) {
	spec := relatedHistorySpec()
	svc := &modelService{spec: spec, model: spec.Models[1]}
	before := Record{"requestId": "req-1", "description": "Cement"}
	after := Record{"requestId": "req-1", "description": "Cement"}
	changes := []history.Change{{Field: "quantity", From: 1, To: 2}}

	entries := svc.relatedParentHistoryEntries(
		"org-1", history.ActionUpdate, "line-1", "user-1", before, after, changes,
	)
	if len(entries) != 1 {
		t.Fatalf("expected one parent entry, got %+v", entries)
	}
	entry := entries[0]
	if entry.App != "procure" || entry.Model != "purchase_request" || entry.RecordID != "req-1" {
		t.Fatalf("wrong parent target: %+v", entry)
	}
	if entry.Action != history.ActionUpdate || entry.ActorID != "user-1" {
		t.Fatalf("wrong action/actor: %+v", entry)
	}
	if entry.RelatedApp != "procure" || entry.RelatedModel != "purchase_request_line" ||
		entry.RelatedRecordID != "line-1" || entry.RelatedLabel != "Cement" {
		t.Fatalf("wrong related metadata: %+v", entry)
	}
	if len(entry.Changes) != 1 || entry.Changes[0].Field != "quantity" {
		t.Fatalf("wrong changes: %+v", entry.Changes)
	}
}

func TestRelatedParentHistoryEntriesRespectsDisabledRelations(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*appspec.AppSpec)
	}{
		{
			name: "model disabled",
			mutate: func(spec *appspec.AppSpec) {
				spec.Models[0].History = boolFlag(false)
			},
		},
		{
			name: "parent field disabled",
			mutate: func(spec *appspec.AppSpec) {
				spec.Models[0].Fields[0].History = boolFlag(false)
			},
		},
		{
			name: "child field disabled",
			mutate: func(spec *appspec.AppSpec) {
				spec.Models[1].Fields[0].History = boolFlag(false)
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			spec := relatedHistorySpec()
			tc.mutate(&spec)
			svc := &modelService{spec: spec, model: spec.Models[1]}
			entries := svc.relatedParentHistoryEntries(
				"org-1", history.ActionUpdate, "line-1", "user-1",
				Record{"requestId": "req-1"}, Record{"requestId": "req-1"}, nil,
			)
			if len(entries) != 0 {
				t.Fatalf("expected no related entries, got %+v", entries)
			}
		})
	}
}

func TestRelatedParentHistoryEntriesIncludeOldAndNewParent(t *testing.T) {
	spec := relatedHistorySpec()
	svc := &modelService{spec: spec, model: spec.Models[1]}
	entries := svc.relatedParentHistoryEntries(
		"org-1", history.ActionUpdate, "line-1", "user-1",
		Record{"requestId": "req-2"}, Record{"requestId": "req-1"}, nil,
	)
	if len(entries) != 2 || entries[0].RecordID != "req-1" || entries[1].RecordID != "req-2" {
		t.Fatalf("expected old and new parent entries, got %+v", entries)
	}
}

func TestHistorySubjectLabelTruncatesAndPrefersDescription(t *testing.T) {
	rec := Record{"description": "Cement", "name": "Other"}
	if got := historySubjectLabel(rec); got != "Cement" {
		t.Fatalf("label = %q", got)
	}
	long := Record{"description": strings.Repeat("x", maxHistoryLabelLength+10)}
	if got := historySubjectLabel(long); len([]rune(got)) != maxHistoryLabelLength {
		t.Fatalf("label length = %d", len([]rune(got)))
	}
}

func TestHistoryCreateChangesSkipsEmptyComputedAndOne2Many(t *testing.T) {
	rec := Record{
		"id":       "r1",
		"name":     "Alpha",
		"note":     "",
		"active":   false,
		"labels":   []string{"a", "b"},
		"derived":  "Alpha!",
		"children": []string{"c1"},
	}

	changes := historyCreateChanges(historyTestModel(), rec)
	if len(changes) != 2 {
		t.Fatalf("expected 2 changes, got %+v", changes)
	}
	if changes[0].Field != "name" || changes[0].To != "Alpha" {
		t.Fatalf("unexpected name change: %+v", changes[0])
	}
	if changes[1].Field != "labels" {
		t.Fatalf("unexpected labels change: %+v", changes[1])
	}
}

func TestHistoryUpdateChangesReportsFieldDeltas(t *testing.T) {
	before := Record{
		"name":    "Alpha",
		"note":    "old note",
		"active":  true,
		"labels":  []string{"a"},
		"derived": "Alpha!",
	}
	after := Record{
		"name":    "Beta",
		"note":    "old note",
		"active":  false,
		"labels":  []string{"a", "b"},
		"derived": "Beta!",
	}

	changes := historyUpdateChanges(historyTestModel(), before, after)
	assertHistoryChange := func(field string, from, to any) {
		t.Helper()
		for _, change := range changes {
			if change.Field == field && reflect.DeepEqual(change.From, from) && reflect.DeepEqual(change.To, to) {
				return
			}
		}
		t.Fatalf("missing change %s %v -> %v in %+v", field, from, to, changes)
	}
	assertHistoryChange("name", "Alpha", "Beta")
	assertHistoryChange("active", true, false)
	assertHistoryChange("labels", []string{"a"}, []string{"a", "b"})
	for _, change := range changes {
		if change.Field == "note" || change.Field == "derived" || change.Field == "children" {
			t.Fatalf("unexpected change: %+v", changes)
		}
	}
}

func TestHistoryUpdateChangesIgnoresEquivalentEmptyValues(t *testing.T) {
	before := Record{"note": nil, "labels": []string{}}
	after := Record{"note": "", "labels": []string(nil)}
	changes := historyUpdateChanges(historyTestModel(), before, after)
	if len(changes) != 0 {
		t.Fatalf("expected no changes, got %+v", changes)
	}
}

func TestHistoryActorUsesContextActorThenPrincipal(t *testing.T) {
	ctx := auth.WithPrincipal(context.Background(), &auth.Principal{UserID: "principal"})
	if got := historyActor(ctx, "author"); got != "author" {
		t.Fatalf("primary actor ignored: %q", got)
	}
	if got := historyActor(ctx, ""); got != "principal" {
		t.Fatalf("principal fallback failed: %q", got)
	}
	actorCtx := WithActor(ctx, "workflow-user")
	if got := actorID(actorCtx); got != "workflow-user" {
		t.Fatalf("context actor ignored: %q", got)
	}
}

func TestPublishScreenInjectsHistoryAfterFormInRow(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "RequestForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "row",
			Resizable: true,
			Items: []appspec.ViewLayoutSpec{
				{Component: "form", Span: 10},
				{Component: "relations", Span: 2},
			},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "purchase_request"},
			{ID: "relations", Kind: "relations", Model: "purchase_request"},
		},
	}
	out := publishScreen(nil, appspec.AppSpec{}, sc)
	screen := findView(out, "RequestForm")
	if screen == nil || screen.Layout == nil {
		t.Fatalf("screen view missing: %+v", out)
	}
	items := screen.Layout.Items
	if len(items) != 3 {
		t.Fatalf("expected form, history, relations; got %+v", items)
	}
	if items[0].Component != "form" || items[1].Component != "form_history" || items[2].Component != "relations" {
		t.Fatalf("unexpected layout order: %+v", items)
	}
	if items[1].Span != 2 {
		t.Fatalf("history should match relations span, got %+v", items[1])
	}
	if !containsString(screen.Components, "form_history") {
		t.Fatalf("screen components missing synthetic history: %+v", screen.Components)
	}
	historyView := findView(out, "RequestForm.form_history")
	if historyView == nil || historyView.Kind != views.HistoryView || historyView.Model != "purchase_request" {
		t.Fatalf("synthetic history view missing: %+v", out)
	}
}

func TestPublishScreenWrapsColumnFormAndHistoryHorizontally(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "TopicForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "column",
			Items: []appspec.ViewLayoutSpec{
				{Component: "form"},
			},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "topic"},
		},
	}
	out := publishScreen(nil, appspec.AppSpec{}, sc)
	screen := findView(out, "TopicForm")
	if screen == nil || screen.Layout == nil {
		t.Fatalf("screen view missing: %+v", out)
	}
	root := screen.Layout
	if len(root.Items) != 1 {
		t.Fatalf("expected one wrapped row inside column root, got %+v", root)
	}
	row := root.Items[0]
	if row.Direction != "row" || !row.Resizable || len(row.Items) != 2 {
		t.Fatalf("expected wrapped horizontal row, got %+v", row)
	}
	if row.Items[0].Component != "form" || row.Items[1].Component != "form_history" {
		t.Fatalf("unexpected wrapper items: %+v", row.Items)
	}
	if row.Items[0].Span != autoHistoryFormWeight || row.Items[1].Span != autoHistoryDefaultSpan {
		t.Fatalf("unexpected track spans: %+v", row.Items)
	}
}

func TestPublishScreenSkipsHistoryWhenExplicit(t *testing.T) {
	sc := appspec.ViewSpec{
		Name: "CustomForm",
		Layout: appspec.ViewLayoutSpec{
			Direction: "row",
			Items: []appspec.ViewLayoutSpec{
				{Component: "form", Span: 4},
				{Component: "audit", Span: 1},
			},
		},
		Components: []appspec.ViewComponentSpec{
			{ID: "form", Kind: "form", Model: "topic"},
			{ID: "audit", Kind: "history", Model: "topic"},
		},
	}
	out := publishScreen(nil, appspec.AppSpec{}, sc)
	screen := findView(out, "CustomForm")
	if screen == nil || screen.Layout == nil {
		t.Fatalf("screen view missing: %+v", out)
	}
	if len(screen.Layout.Items) != 2 {
		t.Fatalf("explicit history should not be duplicated: %+v", screen.Layout.Items)
	}
	if findView(out, "CustomForm.form_history") != nil {
		t.Fatalf("unexpected synthetic history view: %+v", out)
	}
}

func findView(list []views.View, name string) *views.View {
	for i := range list {
		if list[i].Name == name {
			return &list[i]
		}
	}
	return nil
}

func containsString(items []string, want string) bool {
	for _, item := range items {
		if item == want {
			return true
		}
	}
	return false
}

func TestPublishHistoryView(t *testing.T) {
	view := publishHistoryView(appspec.ViewSpec{
		Name: "ExampleHistory", Model: "example",
		Label: "Change log", LabelKey: "example.history",
	})
	if view.Kind != views.HistoryView || view.Model != "example" {
		t.Fatalf("unexpected history view: %+v", view)
	}
	if view.Label != "Change log" || view.LabelKey != "example.history" {
		t.Fatalf("unexpected history labels: %+v", view)
	}
}

func TestHistoryDeleteChangesUsesFromValues(t *testing.T) {
	changes := historyDeleteChanges(historyTestModel(), Record{"name": "Alpha", "note": ""})
	if len(changes) != 1 || changes[0].Field != "name" || changes[0].From != "Alpha" {
		t.Fatalf("unexpected delete changes: %+v", changes)
	}
	if changes[0].To != nil {
		t.Fatalf("delete change should have no To: %+v", changes[0])
	}
}

func TestRegisterHistoryAPISchemaBuilds(t *testing.T) {
	host := module.NewHost(chi.NewRouter(), slog.Default())
	RegisterHistoryAPI(host)
	if _, err := host.GQL.Schema(); err != nil {
		t.Fatalf("history GraphQL schema: %v", err)
	}
}
