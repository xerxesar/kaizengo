package engine

import (
	"context"
	"fmt"
	"testing"

	"kaizengo/internal/domain/appspec"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type sequenceRow struct {
	value int64
}

func (r sequenceRow) Scan(dest ...any) error {
	target, ok := dest[0].(*int64)
	if !ok {
		return fmt.Errorf("unexpected scan target %T", dest[0])
	}
	*target = r.value
	return nil
}

type independentSequencePool struct {
	next     int64
	executes int
}

func (p *independentSequencePool) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	p.executes++
	return pgconn.CommandTag{}, nil
}

func (p *independentSequencePool) QueryRow(context.Context, string, ...any) pgx.Row {
	p.next++
	return sequenceRow{value: p.next}
}

func TestAssignCodeFieldsUsesIndependentSequencePool(t *testing.T) {
	pool := &independentSequencePool{}
	service := &modelService{
		sequencePool: pool,
		spec:         appspec.AppSpec{Name: "mines"},
		model: appspec.ModelSpec{Name: "borehole", Fields: []appspec.FieldSpec{
			{Name: "code", Type: "code", Prefix: "BH/", Padding: 5},
			{Name: "name", Type: "code", Prefix: "BH", Padding: 4},
		}},
	}
	fields := map[string]any{}

	if err := service.assignCodeFields(context.Background(), "org-1", fields); err != nil {
		t.Fatal(err)
	}
	if fields["code"] != "BH/00001" || fields["name"] != "BH0002" {
		t.Fatalf("assigned fields = %#v", fields)
	}
	if pool.next != 2 {
		t.Fatalf("sequence allocations = %d, want 2", pool.next)
	}
}
