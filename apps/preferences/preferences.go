package preferences

import (
	"fmt"
	"strings"

	"kaizengo/internal/platform/config"
	"kaizengo/internal/platform/i18n"
	ptime "kaizengo/internal/platform/time"
)

type preferenceDefaults struct {
	Locale      string
	Calendar    string
	Timezone    string
	MenuDisplay string
	Theme       string
}

type preferenceSnapshot struct {
	Locale         string
	Calendar       string
	Timezone       string
	MenuDisplay    string
	Theme          string
	HasPreferences bool
	Defaults       preferenceDefaults
	Locales        []i18n.LocaleInfo
	Calendars      []ptime.Calendar
}

func currentDefaults() preferenceDefaults {
	locale := i18n.Locale()
	if !i18n.Has(locale) {
		locale = "en"
	}
	calendar := ptime.Resolve(config.DefaultCalendar())
	if c, ok := ptime.Get(calendar); !ok || !ptime.Enabled(c.ID()) {
		calendar = "gregorian"
	}
	timezone := config.DefaultTimezone()
	if _, err := ptime.Location(timezone); err != nil {
		timezone = "UTC"
	}
	menuDisplay := config.MenuDisplay()
	if !config.ValidMenuDisplay(menuDisplay) {
		menuDisplay = config.DefaultMenuDisplay
	}
	theme := config.Theme()
	if !config.ValidTheme(theme) {
		theme = config.DefaultTheme
	}
	return preferenceDefaults{
		Locale: locale, Calendar: calendar, Timezone: timezone,
		MenuDisplay: menuDisplay, Theme: theme,
	}
}

func buildSnapshot(stored *StoredPreference) preferenceSnapshot {
	defaults := currentDefaults()
	snap := preferenceSnapshot{
		Locale:      defaults.Locale,
		Calendar:    defaults.Calendar,
		Timezone:    defaults.Timezone,
		MenuDisplay: defaults.MenuDisplay,
		Theme:       defaults.Theme,
		Defaults:    defaults,
		Locales:     i18n.LocaleInfos(),
		Calendars:   ptime.EnabledCalendars(),
	}
	if stored == nil {
		return snap
	}
	snap.HasPreferences = true
	if i18n.Has(strings.TrimSpace(stored.Locale)) {
		snap.Locale = strings.TrimSpace(stored.Locale)
	}
	if raw := strings.TrimSpace(stored.Calendar); raw != "" {
		if c, ok := ptime.Get(raw); ok && ptime.Enabled(c.ID()) {
			snap.Calendar = c.ID()
		}
	}
	if tz := strings.TrimSpace(stored.Timezone); tz != "" {
		if _, err := ptime.Location(tz); err == nil {
			snap.Timezone = tz
		}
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
	pref, err := validateDisplayPreference(locale, "", "", menuDisplay, theme)
	if err != nil {
		return StoredPreference{}, err
	}
	return StoredPreference{Locale: pref.Locale, MenuDisplay: pref.MenuDisplay, Theme: pref.Theme}, nil
}

func validateDisplayPreference(locale, calendar, timezone, menuDisplay, theme string) (StoredPreference, error) {
	locale = strings.TrimSpace(locale)
	calendar = ptime.Resolve(calendar)
	timezone = strings.TrimSpace(timezone)
	menuDisplay = strings.TrimSpace(menuDisplay)
	theme = strings.TrimSpace(theme)
	if locale == "" || !i18n.Has(locale) {
		return StoredPreference{}, fmt.Errorf("unknown locale %q", locale)
	}
	if calendar == "" {
		calendar = "gregorian"
	}
	c, ok := ptime.Get(calendar)
	if !ok || !ptime.Enabled(c.ID()) {
		return StoredPreference{}, fmt.Errorf("calendar %q is not enabled", calendar)
	}
	if timezone == "" {
		timezone = "UTC"
	}
	if _, err := ptime.Location(timezone); err != nil {
		return StoredPreference{}, fmt.Errorf("unknown timezone %q", timezone)
	}
	if !config.ValidMenuDisplay(menuDisplay) {
		return StoredPreference{}, fmt.Errorf("unknown menu display %q", menuDisplay)
	}
	if !config.ValidTheme(theme) {
		return StoredPreference{}, fmt.Errorf("unknown theme %q", theme)
	}
	return StoredPreference{
		Locale: locale, Calendar: c.ID(), Timezone: timezone,
		MenuDisplay: menuDisplay, Theme: theme,
	}, nil
}
