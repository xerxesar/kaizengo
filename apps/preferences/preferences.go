package preferences

import (
	"fmt"
	"strings"

	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/i18n"
)

type preferenceDefaults struct {
	Locale      string
	MenuDisplay string
	Theme       string
}

type preferenceSnapshot struct {
	Locale         string
	MenuDisplay    string
	Theme          string
	HasPreferences bool
	Defaults       preferenceDefaults
	Locales        []i18n.LocaleInfo
}

func currentDefaults() preferenceDefaults {
	locale := i18n.Locale()
	if !i18n.Has(locale) {
		locale = "en"
	}
	menuDisplay := config.MenuDisplay()
	if !config.ValidMenuDisplay(menuDisplay) {
		menuDisplay = config.DefaultMenuDisplay
	}
	theme := config.Theme()
	if !config.ValidTheme(theme) {
		theme = config.DefaultTheme
	}
	return preferenceDefaults{Locale: locale, MenuDisplay: menuDisplay, Theme: theme}
}

func buildSnapshot(stored *StoredPreference) preferenceSnapshot {
	defaults := currentDefaults()
	snap := preferenceSnapshot{
		Locale:      defaults.Locale,
		MenuDisplay: defaults.MenuDisplay,
		Theme:       defaults.Theme,
		Defaults:    defaults,
		Locales:     i18n.LocaleInfos(),
	}
	if stored == nil {
		return snap
	}
	snap.HasPreferences = true
	if i18n.Has(strings.TrimSpace(stored.Locale)) {
		snap.Locale = strings.TrimSpace(stored.Locale)
	}
	if config.ValidMenuDisplay(stored.MenuDisplay) {
		snap.MenuDisplay = strings.TrimSpace(stored.MenuDisplay)
	}
	if config.ValidTheme(stored.Theme) {
		snap.Theme = strings.TrimSpace(stored.Theme)
	}
	return snap
}

func validatePreference(locale, menuDisplay, theme string) (StoredPreference, error) {
	locale = strings.TrimSpace(locale)
	menuDisplay = strings.TrimSpace(menuDisplay)
	theme = strings.TrimSpace(theme)
	if locale == "" || !i18n.Has(locale) {
		return StoredPreference{}, fmt.Errorf("unknown locale %q", locale)
	}
	if !config.ValidMenuDisplay(menuDisplay) {
		return StoredPreference{}, fmt.Errorf("unknown menu display %q", menuDisplay)
	}
	if !config.ValidTheme(theme) {
		return StoredPreference{}, fmt.Errorf("unknown theme %q", theme)
	}
	return StoredPreference{Locale: locale, MenuDisplay: menuDisplay, Theme: theme}, nil
}
