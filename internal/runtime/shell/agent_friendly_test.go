package shell

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

type agentFriendlyExec struct{ lastQuery string }

func (e *agentFriendlyExec) Exec(_ context.Context, q string, vars map[string]any) (map[string]any, error) {
	e.lastQuery = q
	if strings.Contains(q, "platformCatalog") {
		items := operation{
			App: "demo", Kind: "query", Name: "items", Field: "demoItems", Operation: "query", Model: "item",
			Description: "List items.", Returns: "[DemoItem!]!", ReturnFields: []string{"id", "name", "status", "authorId"},
			Args: []opArg{
				{Name: "q", Type: "String"},
				{Name: "domain", Type: "String"},
				{Name: "page", Type: "Int"},
				{Name: "pageSize", Type: "Int"},
			},
			Fields: []opField{
				{Name: "id", Type: "ID!", Required: true},
				{Name: "name", Type: "String"},
				{Name: "status", Type: "String", Values: []string{"open", "closed"}},
				{Name: "authorId", Type: "ID!"},
			},
			LifecycleField: "status",
			Lifecycle:      []opLifecycle{{From: []string{"open"}, To: []string{"closed"}, Command: "closeItem"}},
		}
		groups := operation{
			App: "demo", Kind: "query", Name: "itemsGroups", Field: "demoItemsGroups", Operation: "query", Model: "item",
			Args:            []opArg{{Name: "domain", Type: "String"}, {Name: "groupBy", Type: "[String!]"}},
			ReturnFields:    []string{"count", "values"},
			GroupableFields: []string{"name", "status"},
		}
		closeItem := operation{
			App: "demo", Kind: "command", Name: "closeItem", Field: "demoCloseItem", Operation: "mutation", Model: "item",
			Args:         []opArg{{Name: "id", Type: "ID!", Required: true}},
			ReturnFields: []string{"id", "name", "status"},
		}
		app, _ := vars["app"].(string)
		if app == "missing" {
			return map[string]any{"platformCatalog": []operation{}}, nil
		}
		if app == "" || app == "demo" {
			return map[string]any{"platformCatalog": []operation{items, groups, closeItem}}, nil
		}
		return map[string]any{"platformCatalog": []operation{}}, nil
	}
	if strings.Contains(q, "demoItemsGroups") {
		return map[string]any{"demoItemsGroups": []any{
			map[string]any{"count": 2, "values": []any{"open"}},
		}}, nil
	}
	if strings.Contains(q, "demoItems") {
		rows := make([]any, 0, 50)
		for i := 0; i < 50; i++ {
			rows = append(rows, map[string]any{
				"id": fmt.Sprintf("id-%d", i), "name": fmt.Sprintf("Item %d", i), "status": "open", "authorId": "u1",
			})
		}
		return map[string]any{"demoItems": rows}, nil
	}
	return map[string]any{}, nil
}

func TestDescribeTypedFieldsLifecycleAndJSON(t *testing.T) {
	ex := &agentFriendlyExec{}
	res := Run(context.Background(), ex, "describe demo.items")
	if !res.OK {
		t.Fatalf("describe failed: %s", res.Output)
	}
	resGroups := Run(context.Background(), ex, "describe demo.itemsGroups")
	if !resGroups.OK || !strings.Contains(resGroups.Output, "groupable/orderable fields: name, status") {
		t.Fatalf("describe groups missing groupable fields: %+v", resGroups)
	}
	for _, want := range []string{
		"returns [DemoItem!]! (1 audit fields hidden; add --all to include)",
		"status", "one of: open, closed",
		"lifecycle status:", "open -> closed  closeItem",
	} {
		if !strings.Contains(res.Output, want) {
			t.Fatalf("describe missing %q:\n%s", want, res.Output)
		}
	}
	if strings.Contains(res.Output, "authorId") {
		t.Fatalf("audit field should be hidden without --all:\n%s", res.Output)
	}
	all := Run(context.Background(), ex, "describe demo.items --all")
	if !all.OK || !strings.Contains(all.Output, "authorId") {
		t.Fatalf("--all should include audit field: %+v", all)
	}
	res = Run(context.Background(), ex, "describe demo.items --json")
	if !res.OK {
		t.Fatalf("describe --json failed: %s", res.Output)
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(res.Output), &payload); err != nil {
		t.Fatalf("describe --json output is not JSON: %v\n%s", err, res.Output)
	}
	for _, key := range []string{"fields", "lifecycle", "lifecycleField", "returnFields"} {
		if _, ok := payload[key]; !ok {
			t.Fatalf("describe JSON missing %q: %s", key, res.Output)
		}
	}
}

func TestLsSummaryFilteringAndUnknownApp(t *testing.T) {
	ex := &agentFriendlyExec{}
	res := Run(context.Background(), ex, "ls")
	if !res.OK || !strings.Contains(res.Output, "demo") || !strings.Contains(res.Output, "ls <app>") {
		t.Fatalf("ls summary unexpected: %+v", res)
	}
	if data, ok := res.Data.([]map[string]any); !ok || len(data) == 0 {
		t.Fatalf("ls summary data should be structured app rows: %#v", res.Data)
	}
	res = Run(context.Background(), ex, "ls demo query item")
	if !res.OK || !strings.Contains(res.Output, "demo.items") || strings.Contains(res.Output, "demo.closeItem") {
		t.Fatalf("ls query filter unexpected:\n%s", res.Output)
	}
	res = Run(context.Background(), ex, "ls demo command close")
	if !res.OK || !strings.Contains(res.Output, "demo.closeItem") || strings.Contains(res.Output, "demo.items") {
		t.Fatalf("ls command filter unexpected:\n%s", res.Output)
	}
	res = Run(context.Background(), ex, "ls missing")
	if res.OK || !strings.Contains(res.Output, `unknown app "missing"`) || !strings.Contains(res.Output, "demo") {
		t.Fatalf("unknown app should error with available apps: %+v", res)
	}
	res = Run(context.Background(), ex, "ls demo query zzz")
	if !res.OK || !strings.Contains(res.Output, "no matching operations") {
		t.Fatalf("empty filter result unexpected: %+v", res)
	}
}

func TestDomainFilterValidationAndGroupsRequirement(t *testing.T) {
	ex := &agentFriendlyExec{}
	op := operation{
		App: "demo", Kind: "query", Name: "items", Field: "demoItems", Operation: "query",
		ReturnFields: []string{"id", "status"},
		Args:         []opArg{{Name: "domain", Type: "String"}, {Name: "groupBy", Type: "[String!]"}},
		Fields: []opField{
			{Name: "id", Type: "ID!"},
			{Name: "status", Type: "String", Values: []string{"open", "closed"}},
		},
	}
	if _, err := parseInvocation(op, []string{`domain=[[status,=,open]]`}); err == nil || !strings.Contains(err.Error(), "domain must be a JSON array") {
		t.Fatalf("malformed domain error = %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[["stat","=","open"]]`}); err == nil || !strings.Contains(err.Error(), "unknown domain field") {
		t.Fatalf("unknown domain field error = %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[["status","=","bogus"]]`}); err == nil || !strings.Contains(err.Error(), "invalid value") || !strings.Contains(err.Error(), "open, closed") {
		t.Fatalf("invalid enum domain error = %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[["|",["status","=","open"],["status","in",["closed"]]]]`}); err != nil {
		t.Fatalf("valid domain rejected: %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[["status"]]`}); err == nil || !strings.Contains(err.Error(), "domain leaf") {
		t.Fatalf("short domain leaf error = %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[["|",["status","=","open"]]]`}); err == nil || !strings.Contains(err.Error(), "needs two operands") {
		t.Fatalf("bad domain prefix error = %v", err)
	}
	if _, err := parseInvocation(op, []string{`domain=[]`}); err != nil {
		t.Fatalf("empty domain should be accepted: %v", err)
	}
	groups := op
	groups.Name = "itemsGroups"
	groups.GroupableFields = []string{"name", "status"}
	if _, err := parseInvocation(groups, nil); err == nil || !strings.Contains(err.Error(), "requires groupBy") {
		t.Fatalf("groups without groupBy error = %v", err)
	}
	if _, err := parseInvocation(groups, []string{"groupBy=status"}); err != nil {
		t.Fatalf("groups with groupBy rejected: %v", err)
	}
	if _, err := parseInvocation(groups, []string{"groupBy=state"}); err == nil || !strings.Contains(err.Error(), "unknown groupBy/orderBy field") || !strings.Contains(err.Error(), "name, status") {
		t.Fatalf("unknown groupBy field error = %v", err)
	}
	res := Run(context.Background(), ex, "run demo.closeItem --dry-run id=id-1")
	if res.OK || !strings.Contains(res.Output, "does not support --dry-run") {
		t.Fatalf("run --dry-run error = %+v", res)
	}
}

func TestQueryDefaultsLimitFieldsAndJSON(t *testing.T) {
	ex := &agentFriendlyExec{}
	res := Run(context.Background(), ex, "query demo.items")
	if !res.OK {
		t.Fatalf("query failed: %s", res.Output)
	}
	if strings.Contains(ex.lastQuery, "authorId") {
		t.Fatalf("default query should not request audit fields: %s", ex.lastQuery)
	}
	if !strings.Contains(ex.lastQuery, "$pageSize: Int") || !strings.Contains(res.Output, "pageSize defaulted to 50") {
		t.Fatalf("default pageSize not applied: query=%s output=%s", ex.lastQuery, res.Output)
	}
	res = Run(context.Background(), ex, "query demo.items --fields id,name --json")
	if !res.OK {
		t.Fatalf("query --json failed: %s", res.Output)
	}
	var rows []map[string]any
	if err := json.Unmarshal([]byte(res.Output), &rows); err != nil || len(rows) != 50 {
		t.Fatalf("query --json output not JSON rows: %v\n%s", err, res.Output)
	}
	res = Run(context.Background(), ex, "query demo.items pageSize=5 --fields id")
	if strings.Contains(ex.lastQuery, "authorId") || strings.Contains(res.Output, "pageSize defaulted") {
		t.Fatalf("explicit pageSize/fields should not use defaults: query=%s output=%s", ex.lastQuery, res.Output)
	}
}

func TestGlobalJSONForHelpAndApps(t *testing.T) {
	ex := &agentFriendlyExec{}
	for _, line := range []string{"help --json", "apps --json", "ls demo --json"} {
		res := Run(context.Background(), ex, line)
		if !res.OK {
			t.Fatalf("%s failed: %s", line, res.Output)
		}
		var payload any
		if err := json.Unmarshal([]byte(res.Output), &payload); err != nil {
			t.Fatalf("%s output is not JSON: %v\n%s", line, err, res.Output)
		}
	}
}
