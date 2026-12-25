package appspec

import "testing"

func TestCommandPatchModel(t *testing.T) {
	models := map[string]struct{}{"purchase_request": {}}
	patch := CommandSpec{
		Name: "approveRequest",
		Args: []FieldSpec{
			{Name: "id", Type: "string", Required: true},
			{Name: "status", Type: "enum", Required: true, Values: []string{"approved", "rejected"}},
		},
		Returns: "purchase_request",
	}
	if m, ok := patch.PatchModel(models); !ok || m != "purchase_request" {
		t.Fatalf("PatchModel=%q ok=%v", m, ok)
	}
	if m, ok := (CommandSpec{
		Name:    "installApp",
		Args:    []FieldSpec{{Name: "name", Type: "string", Required: true}},
		Returns: "app",
	}).PatchModel(map[string]struct{}{"app": {}}); ok {
		t.Fatalf("installApp should not patch, got %q", m)
	}
	dismiss := CommandSpec{
		Name:    "dismissRun",
		Args:    []FieldSpec{{Name: "id", Type: "string", Required: true}},
		Returns: "run",
	}
	if m, ok := dismiss.PatchModel(map[string]struct{}{"run": {}}); ok {
		t.Fatalf("id-only dismissRun should not patch, got %q", m)
	}
}

func TestValidateCommandPatchArgs(t *testing.T) {
	model := ModelSpec{
		Name: "purchase_request",
		Fields: []FieldSpec{
			{Name: "status", Type: "enum", Readonly: true, Values: []string{"draft", "approved", "rejected"}},
		},
	}
	cmd := CommandSpec{
		Name: "approveRequest",
		Args: []FieldSpec{
			{Name: "id", Type: "string", Required: true},
			{Name: "status", Type: "enum", Required: true, Values: []string{"approved", "rejected"}},
		},
	}
	if err := validateCommandPatchArgs(cmd, model); err != nil {
		t.Fatal(err)
	}
	cmd.Args[1].Values = []string{"bogus"}
	if err := validateCommandPatchArgs(cmd, model); err == nil {
		t.Fatal("expected enum subset validation error")
	}
}
