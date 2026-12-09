package engine

import (
	"context"
	"testing"

	"kaizengo/internal/domain/appspec"
)

func TestWithInternal(t *testing.T) {
	if IsInternal(context.Background()) {
		t.Fatal("plain context should not be internal")
	}
	if IsInternal(nil) {
		t.Fatal("nil context should not be internal")
	}
	ctx := WithInternal(context.Background())
	if !IsInternal(ctx) {
		t.Fatal("WithInternal context should be internal")
	}
	if !IsInternal(WithInternal(nil)) {
		t.Fatal("WithInternal(nil) should still mark the context")
	}
	if !AllowsInternalWrite(ctx) {
		t.Fatal("WithInternal should allow internal writes")
	}
	write := WithInternalWrite(context.Background())
	if IsInternal(write) {
		t.Fatal("WithInternalWrite should not skip ACL")
	}
	if !AllowsInternalWrite(write) {
		t.Fatal("WithInternalWrite should allow internal writes")
	}
	patch := WithCommandPatch(context.Background())
	if AllowsCommandPatch(patch) {
		if IsInternal(patch) {
			t.Fatal("WithCommandPatch should not be full internal")
		}
	} else {
		t.Fatal("WithCommandPatch should allow readonly patch writes")
	}
}

func TestCommandPatchAllowsReadonlyField(t *testing.T) {
	s := &modelService{model: appspec.ModelSpec{
		Name: "purchase_request",
		Fields: []appspec.FieldSpec{
			{Name: "title", Type: "string"},
			{Name: "status", Type: "enum", Readonly: true, Values: []string{"draft", "approved"}},
		},
	}}
	plain, err := s.normalizeFields(context.Background(), map[string]any{"status": "approved"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(plain) != 0 {
		t.Fatalf("generic update should drop readonly, got %+v", plain)
	}
	patched, err := s.normalizeFields(WithCommandPatch(context.Background()), map[string]any{"status": "approved"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if patched["status"] != "approved" {
		t.Fatalf("patch update: %+v", patched)
	}
}
