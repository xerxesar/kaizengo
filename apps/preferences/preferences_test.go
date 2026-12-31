package preferences

import (
	"testing"

	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/i18n"
	_ "kaizengo/internal/platform/time/persian"
)

func resetDefaults(t *testing.T) {
	t.Helper()
	prevLocale := i18n.Locale()
	prevMenu := config.MenuDisplay()
	prevTheme := config.Theme()
	t.Cleanup(func() {
		i18n.SetLocale(prevLocale)
		config.SetMenuDisplay(prevMenu)
		config.SetTheme(prevTheme)
	})
}

func TestBuildSnapshotFallsBackToSettingsDefaults(t *testing.T) {
	resetDefaults(t)
	i18n.SetLocale("fa")
	config.SetMenuDisplay(config.MenuDisplaySidebar)
	config.SetTheme("kaizen")

	snap := buildSnapshot(nil)
	if snap.HasPreferences {
		t.Fatal("expected hasPreferences=false without a stored row")
	}
	if snap.Locale != "fa" || snap.MenuDisplay != "sidebar" || snap.Theme != "kaizen" {
		t.Fatalf("snapshot = %#v", snap)
	}
	if snap.Defaults.Locale != "fa" || snap.Defaults.MenuDisplay != "sidebar" || snap.Defaults.Theme != "kaizen" {
		t.Fatalf("defaults = %#v", snap.Defaults)
	}
}

func TestBuildSnapshotLegacyEmptyCalendarUsesDefault(t *testing.T) {
	resetDefaults(t)
	prevCalendar := config.DefaultCalendar()
	t.Cleanup(func() { config.SetDefaultCalendar(prevCalendar) })
	config.SetDefaultCalendar("persian")
	snap := buildSnapshot(&StoredPreference{Locale: "en", MenuDisplay: "top", Theme: "carbon"})
	if snap.Calendar != "persian" {
		t.Fatalf("calendar = %q, want platform default persian for legacy empty row", snap.Calendar)
	}
}

func TestBuildSnapshotUsesStoredPreference(t *testing.T) {
	resetDefaults(t)
	i18n.SetLocale("fa")
	config.SetMenuDisplay(config.MenuDisplaySidebar)
	config.SetTheme("kaizen")

	snap := buildSnapshot(&StoredPreference{Locale: "en", MenuDisplay: "top", Theme: "carbon"})
	if !snap.HasPreferences {
		t.Fatal("expected hasPreferences=true with a stored row")
	}
	if snap.Locale != "en" || snap.MenuDisplay != "top" || snap.Theme != "carbon" {
		t.Fatalf("snapshot = %#v", snap)
	}
	if snap.Defaults.Locale != "fa" || snap.Defaults.MenuDisplay != "sidebar" || snap.Defaults.Theme != "kaizen" {
		t.Fatalf("defaults = %#v", snap.Defaults)
	}
}

func TestValidatePreference(t *testing.T) {
	resetDefaults(t)
	pref, err := validatePreference(" en ", " sidebar ", " modern ")
	if err != nil {
		t.Fatal(err)
	}
	if pref.Locale != "en" || pref.MenuDisplay != "sidebar" || pref.Theme != "modern" {
		t.Fatalf("pref = %#v", pref)
	}
	for _, tc := range []struct {
		locale, menu, theme string
	}{
		{"zz", "top", "carbon"},
		{"en", "square", "carbon"},
		{"en", "top", "neon"},
	} {
		if _, err := validatePreference(tc.locale, tc.menu, tc.theme); err == nil {
			t.Fatalf("validatePreference(%q, %q, %q) succeeded", tc.locale, tc.menu, tc.theme)
		}
	}
}
