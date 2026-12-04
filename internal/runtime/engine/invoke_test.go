package engine

import (
	"context"
	"testing"

	"kaizengo/internal/host/module"
)

func TestOpsStayOnTheirHost(t *testing.T) {
	a := module.NewHost(nil, nil)
	b := module.NewHost(nil, nil)
	t.Cleanup(func() {
		clearAppOps(a, "demo")
		clearAppOps(b, "demo")
	})

	RegisterOp("demo", KindQuery, "items", "demo.query.items", "read", a, func(context.Context, string, string, map[string]any) (any, error) {
		return "from-a", nil
	})
	RegisterOp("demo", KindQuery, "items", "demo.query.items", "read", b, func(context.Context, string, string, map[string]any) (any, error) {
		return "from-b", nil
	})

	gotA, err := Invoke(context.Background(), a, "demo.items", Call{System: true}, nil)
	if err != nil {
		t.Fatal(err)
	}
	gotB, err := Invoke(context.Background(), b, "demo.items", Call{System: true}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if gotA != "from-a" || gotB != "from-b" {
		t.Fatalf("ops crossed hosts: a=%v b=%v", gotA, gotB)
	}

	clearAppOps(a, "demo")
	if _, err := Invoke(context.Background(), b, "demo.items", Call{System: true}, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Invoke(context.Background(), a, "demo.items", Call{System: true}, nil); err == nil {
		t.Fatal("cleared host still resolved demo.items")
	}
}
