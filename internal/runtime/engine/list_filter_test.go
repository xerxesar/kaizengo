package engine

import (
	"context"
	"testing"

	"kaizengo/internal/host/module"
)

func TestApplyListFilter(t *testing.T) {
	recs := []Record{{"id": "a"}, {"id": "b"}}
	svc := &modelService{hooks: Hooks{
		ListFilter: func(_ context.Context, _ *module.Host, in []Record) ([]Record, error) {
			out := make([]Record, 0, len(in))
			for _, rec := range in {
				if rec["id"] == "a" {
					out = append(out, rec)
				}
			}
			return out, nil
		},
	}}
	filtered, err := svc.applyListFilter(context.Background(), recs)
	if err != nil {
		t.Fatal(err)
	}
	if len(filtered) != 1 || filtered[0]["id"] != "a" {
		t.Fatalf("filtered = %+v", filtered)
	}
	internal, err := svc.applyListFilter(WithInternal(context.Background()), recs)
	if err != nil {
		t.Fatal(err)
	}
	if len(internal) != 2 {
		t.Fatalf("internal calls should skip list filter, got %+v", internal)
	}
}
