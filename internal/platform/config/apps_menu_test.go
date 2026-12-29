package config

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestAppsMenuDefaultsAndPersist(t *testing.T) {
	path := filepath.Join(t.TempDir(), "apps-menu.json")
	t.Setenv("KaizenGo_APPS_MENU_CONFIG", path)

	if got := AppsMenu(); !reflect.DeepEqual(got, DefaultAppsMenu()) {
		t.Fatalf("defaults = %+v", got)
	}

	saved, err := UpdateAppsMenu(AppsMenuSettings{
		Layout:        "SECTIONS",
		Columns:       2,
		CategoryOrder: []string{" Operations ", "operations", "Workspace", ""},
		HiddenApps:    []string{"audit", "audit", "status"},
	})
	if err != nil {
		t.Fatal(err)
	}
	want := AppsMenuSettings{
		Layout:        AppsMenuLayoutSections,
		Columns:       2,
		CategoryOrder: []string{"Operations", "Workspace"},
		HiddenApps:    []string{"audit", "status"},
	}
	if !reflect.DeepEqual(saved, want) {
		t.Fatalf("saved = %+v, want %+v", saved, want)
	}
	if got := AppsMenu(); !reflect.DeepEqual(got, want) {
		t.Fatalf("reloaded = %+v, want %+v", got, want)
	}
	if info, err := os.Stat(path); err != nil {
		t.Fatal(err)
	} else if info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %o, want 600", info.Mode().Perm())
	}
}

func TestAppsMenuValidation(t *testing.T) {
	t.Setenv("KaizenGo_APPS_MENU_CONFIG", filepath.Join(t.TempDir(), "apps-menu.json"))
	for _, in := range []AppsMenuSettings{
		{Layout: "rows", Columns: 3},
		{Layout: "columns", Columns: 5},
		{Layout: "columns", Columns: -1},
		{Layout: "columns", Columns: 3, HiddenApps: []string{"Bad Name"}},
	} {
		if _, err := UpdateAppsMenu(in); err == nil {
			t.Errorf("UpdateAppsMenu(%+v) expected error", in)
		}
	}
}

func TestAppsMenuInvalidFileFallsBackToDefaults(t *testing.T) {
	path := filepath.Join(t.TempDir(), "apps-menu.json")
	t.Setenv("KaizenGo_APPS_MENU_CONFIG", path)
	if err := os.WriteFile(path, []byte("{bad json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := AppsMenu(); !reflect.DeepEqual(got, DefaultAppsMenu()) {
		t.Fatalf("invalid file defaults = %+v", got)
	}
}
