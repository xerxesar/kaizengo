package appspec

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseIcon(t *testing.T) {
	cases := []struct {
		raw  string
		kind string
		name string
	}{
		{"", "", ""},
		{"ClipboardList", IconKindLucide, "ClipboardList"},
		{"lucide:clipboard-list", IconKindLucide, "ClipboardList"},
		{"clipboard-list", IconKindLucide, "ClipboardList"},
		{"  users  ", IconKindLucide, "Users"},
		{"assets/logo.svg", IconKindImage, "assets/logo.svg"},
		{"icon.PNG", IconKindImage, "icon.PNG"},
		{"./art/icon.svg", IconKindImage, "art/icon.svg"},
	}
	for _, tc := range cases {
		got := ParseIcon(tc.raw)
		if got.Kind != tc.kind || got.Name != tc.name {
			t.Errorf("ParseIcon(%q) = %+v, want kind=%q name=%q", tc.raw, got, tc.kind, tc.name)
		}
	}
}

func TestResolveIconRef(t *testing.T) {
	cases := map[string]string{
		"":                "",
		"ClipboardList":   "lucide:ClipboardList",
		"clipboard-list":  "lucide:ClipboardList",
		"lucide:users":    "lucide:Users",
		"assets/logo.svg": "/api/apps/forms/icon",
		"assets/mark.PNG": "/api/apps/forms/icon",
	}
	for raw, want := range cases {
		if got := ResolveIconRef("forms", raw); got != want {
			t.Errorf("ResolveIconRef(forms, %q) = %q, want %q", raw, got, want)
		}
	}
}

func TestValidateIconLucide(t *testing.T) {
	for _, raw := range []string{"ClipboardList", "clipboard-list", "lucide:Users", "ShieldCheck"} {
		if err := ValidateIcon("", raw); err != nil {
			t.Errorf("ValidateIcon(%q) unexpected error: %v", raw, err)
		}
	}
	for _, raw := range []string{"not a name", "123Icon", "lucide:", "lucide:bad/name"} {
		if err := ValidateIcon("", raw); err == nil {
			t.Errorf("ValidateIcon(%q) expected error", raw)
		}
	}
}

func TestValidateIconImage(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"assets/logo.svg", "assets/logo.png"} {
		if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(name)), []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for _, raw := range []string{"assets/logo.svg", "assets/logo.png", "./assets/logo.svg"} {
		if err := ValidateIcon(root, raw); err != nil {
			t.Errorf("ValidateIcon(%q) unexpected error: %v", raw, err)
		}
	}
	for _, raw := range []string{
		"assets/missing.svg",
		"../outside.svg",
		"/abs/logo.svg",
		"assets/logo.gif",
		"assets/",
	} {
		if err := ValidateIcon(root, raw); err == nil {
			t.Errorf("ValidateIcon(%q) expected error", raw)
		}
	}
}

func TestIconFilePathRejectsSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.svg")
	if err := os.WriteFile(outside, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "logo.svg")
	if err := os.Symlink(outside, link); err != nil {
		t.Skipf("symlink not supported: %v", err)
	}
	if _, err := IconFilePath(root, "logo.svg"); err == nil {
		t.Fatal("IconFilePath allowed symlink outside app directory")
	}
}
