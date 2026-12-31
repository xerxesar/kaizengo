package engine

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"kaizengo/internal/domain/acl"
	"kaizengo/internal/domain/appspec"
)

func TestSlicePage(t *testing.T) {
	items := []Record{{"id": "1"}, {"id": "2"}, {"id": "3"}, {"id": "4"}, {"id": "5"}}

	full := slicePage(items, ListPageOpts{})
	if full.Total != 5 || len(full.Items) != 5 {
		t.Fatalf("full: got total=%d len=%d", full.Total, len(full.Items))
	}

	p1 := slicePage(items, ListPageOpts{Page: 1, PageSize: 2})
	if p1.Total != 5 || len(p1.Items) != 2 || p1.Items[0]["id"] != "1" {
		t.Fatalf("page1: %+v", p1)
	}

	p3 := slicePage(items, ListPageOpts{Page: 3, PageSize: 2})
	if p3.Total != 5 || len(p3.Items) != 1 || p3.Items[0]["id"] != "5" {
		t.Fatalf("page3: %+v", p3)
	}

	empty := slicePage(items, ListPageOpts{Page: 9, PageSize: 2})
	if empty.Total != 5 || len(empty.Items) != 0 {
		t.Fatalf("empty page: %+v", empty)
	}
}

func TestParseListPageOpts(t *testing.T) {
	opts := parseListPageOpts(map[string]any{"page": 2, "pageSize": 25})
	if opts.Page != 2 || opts.PageSize != 25 {
		t.Fatalf("got %+v", opts)
	}
	opts = parseListPageOpts(map[string]any{"page": float64(3), "pageSize": int32(10)})
	if opts.Page != 3 || opts.PageSize != 10 {
		t.Fatalf("coerced got %+v", opts)
	}
	opts = parseListPageOpts(nil)
	if opts.Page != 1 || opts.PageSize != 0 {
		t.Fatalf("defaults got %+v", opts)
	}

	opts = parseListPageOpts(map[string]any{"orderBy": []string{"amount:desc", "name"}})
	if len(opts.OrderBy) != 2 || opts.OrderBy[0] != "amount:desc" || opts.OrderBy[1] != "name" {
		t.Fatalf("orderBy got %+v", opts.OrderBy)
	}
}

func TestParseOrderTerms(t *testing.T) {
	terms := parseOrderTerms([]string{" amount:desc ", "name", "amount:asc", "", "title:DESC", "code:sideways"})
	if len(terms) != 4 {
		t.Fatalf("got %+v", terms)
	}
	if terms[0] != (orderTerm{field: "amount", desc: true}) {
		t.Fatalf("first term: %+v", terms[0])
	}
	if terms[1] != (orderTerm{field: "name", desc: false}) {
		t.Fatalf("second term: %+v", terms[1])
	}
	if terms[2] != (orderTerm{field: "title", desc: true}) {
		t.Fatalf("third term: %+v", terms[2])
	}
	if terms[3] != (orderTerm{field: "code", desc: false}) {
		t.Fatalf("fourth term: %+v", terms[3])
	}
}

func TestOrderClause(t *testing.T) {
	svc := &modelService{model: appspec.ModelSpec{
		Name: "item",
		Fields: []appspec.FieldSpec{
			{Name: "name", Type: appspec.TypeString},
			{Name: "amount", Type: appspec.TypeInt},
		},
	}}

	clause, err := svc.orderClause(ListPageOpts{OrderBy: []string{"amount:desc", "name"}})
	if err != nil {
		t.Fatal(err)
	}
	want := `ORDER BY "amount" DESC, "name" ASC, updated_at DESC, id ASC`
	if clause != want {
		t.Fatalf("clause = %q, want %q", clause, want)
	}

	grouped, err := svc.orderClause(ListPageOpts{GroupBy: []string{"name"}, OrderBy: []string{"amount:desc"}})
	if err != nil {
		t.Fatal(err)
	}
	wantGrouped := `ORDER BY "name" ASC, "amount" DESC, updated_at DESC, id ASC`
	if grouped != wantGrouped {
		t.Fatalf("grouped clause = %q, want %q", grouped, wantGrouped)
	}

	if _, err := svc.orderClause(ListPageOpts{OrderBy: []string{"missing:asc"}}); err == nil {
		t.Fatal("expected error for unknown order field")
	}
}

func TestGroupableFieldNamesIncludesLaterLifecycleFields(t *testing.T) {
	fields := make([]appspec.FieldSpec, 0, 18)
	for i := 0; i < 17; i++ {
		fields = append(fields, appspec.FieldSpec{Name: fmt.Sprintf("col%02d", i), Type: appspec.TypeString})
	}
	fields = append(fields, appspec.FieldSpec{Name: "state", Type: appspec.TypeEnum})
	names := GroupableFieldNames(appspec.ModelSpec{Name: "sample", Fields: fields})
	if len(names) != 18 || names[len(names)-1] != "state" {
		t.Fatalf("groupable fields = %v, want full list ending in state", names)
	}
}

func TestGroupByErrorListsAvailableFields(t *testing.T) {
	svc := &modelService{model: appspec.ModelSpec{
		Name: "sample",
		Fields: []appspec.FieldSpec{
			{Name: "code", Type: appspec.TypeString},
			{Name: "state", Type: appspec.TypeEnum},
			{Name: "batchIds", Type: appspec.TypeMany2Many},
		},
	}}

	_, err := svc.Groups(context.Background(), "org", ListPageOpts{GroupBy: []string{"missing"}})
	if err == nil || !strings.Contains(err.Error(), "groupBy:") || !strings.Contains(err.Error(), "groupable fields: code, state") {
		t.Fatalf("unknown groupBy error = %v", err)
	}

	_, err = svc.Groups(context.Background(), "org", ListPageOpts{GroupBy: []string{"batchIds"}})
	if err == nil || !strings.Contains(err.Error(), "not a column") || !strings.Contains(err.Error(), "groupable fields: code, state") {
		t.Fatalf("non-column groupBy error = %v", err)
	}
}

func TestRewriteRelationSQLSupportsM2MIsSet(t *testing.T) {
	svc := &modelService{schema: "mines", model: appspec.ModelSpec{Name: "sample"}}

	clause, err := svc.rewriteRelationSQL(`(m2mfilter_batch_ids IS NOT NULL AND m2mfilter_batch_ids::text <> '')`)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(clause, "EXISTS (SELECT 1 FROM") || !strings.Contains(clause, "sample_batch_ids_rel") ||
		strings.Contains(clause, "m2mfilter_") {
		t.Fatalf("is set clause = %q", clause)
	}

	clause, err = svc.rewriteRelationSQL(`(m2mfilter_batch_ids IS NULL OR m2mfilter_batch_ids::text = '')`)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(clause, "NOT (EXISTS (SELECT 1 FROM") || strings.Contains(clause, "m2mfilter_") {
		t.Fatalf("is not set clause = %q", clause)
	}

	if _, err := svc.rewriteRelationSQL(`m2mfilter_batch_ids::text ILIKE $2`); err == nil {
		t.Fatal("unsupported m2m operator should return an error")
	}
}

func TestSortRecords(t *testing.T) {
	svc := &modelService{model: appspec.ModelSpec{
		Name: "item",
		Fields: []appspec.FieldSpec{
			{Name: "name", Type: appspec.TypeString},
			{Name: "amount", Type: appspec.TypeInt},
		},
	}}
	records := []Record{
		{"id": "1", "name": "b", "amount": 10},
		{"id": "2", "name": "a", "amount": 20},
		{"id": "3", "name": "c", "amount": 20},
	}

	sorted, err := svc.sortRecords(records, ListPageOpts{OrderBy: []string{"amount:desc", "name:asc"}})
	if err != nil {
		t.Fatal(err)
	}
	if sorted[0]["id"] != "2" || sorted[1]["id"] != "3" || sorted[2]["id"] != "1" {
		t.Fatalf("unexpected order: %+v", sorted)
	}

	same, err := svc.sortRecords(records, ListPageOpts{})
	if err != nil {
		t.Fatal(err)
	}
	if same[0]["id"] != "1" {
		t.Fatalf("no-order sort should keep input order: %+v", same)
	}
}

func TestNormalizeDomainValues(t *testing.T) {
	svc := &modelService{model: appspec.ModelSpec{
		Name: "item",
		Fields: []appspec.FieldSpec{
			{Name: "name", Type: appspec.TypeString},
			{Name: "amount", Type: appspec.TypeInt},
			{Name: "active", Type: appspec.TypeBool},
		},
	}}
	expr := &acl.DomainExpr{
		Kind: "and",
		Children: []*acl.DomainExpr{
			{Kind: "leaf", Field: "amount", Op: ">=", Value: "10"},
			{Kind: "leaf", Field: "active", Op: "=", Value: "true"},
			{Kind: "leaf", Field: "amount", Op: "in", Value: []any{"1", "2"}},
			{Kind: "leaf", Field: "name", Op: "=", Value: "123"},
		},
	}
	svc.normalizeDomainValues(expr)

	if got, ok := expr.Children[0].Value.(int64); !ok || got != 10 {
		t.Fatalf("int leaf = %#v", expr.Children[0].Value)
	}
	if got, ok := expr.Children[1].Value.(bool); !ok || !got {
		t.Fatalf("bool leaf = %#v", expr.Children[1].Value)
	}
	list, ok := expr.Children[2].Value.([]any)
	if !ok || len(list) != 2 {
		t.Fatalf("in leaf = %#v", expr.Children[2].Value)
	}
	if first, ok := list[0].(int64); !ok || first != 1 {
		t.Fatalf("in first = %#v", list[0])
	}
	if expr.Children[3].Value != "123" {
		t.Fatalf("string leaf changed: %#v", expr.Children[3].Value)
	}
}
