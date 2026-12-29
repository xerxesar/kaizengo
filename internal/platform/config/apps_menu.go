package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
)

const (
	AppsMenuLayoutColumns  = "columns"
	AppsMenuLayoutSections = "sections"
	DefaultAppsMenuColumns = 3
)

// AppsMenuSettings controls the shell's Apps dropdown layout, category order,
// and hidden apps. It is persisted in .kaizengo/apps-menu.json.
type AppsMenuSettings struct {
	Layout        string   `json:"layout"`
	Columns       int      `json:"columns"`
	CategoryOrder []string `json:"categoryOrder"`
	HiddenApps    []string `json:"hiddenApps"`
}

var (
	appsMenuMu     sync.RWMutex
	appsMenuNameRe = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
)

// DefaultAppsMenu returns the built-in apps menu defaults.
func DefaultAppsMenu() AppsMenuSettings {
	return AppsMenuSettings{
		Layout:        AppsMenuLayoutColumns,
		Columns:       DefaultAppsMenuColumns,
		CategoryOrder: []string{},
		HiddenApps:    []string{},
	}
}

func appsMenuConfigPath() string {
	if p := strings.TrimSpace(os.Getenv("KaizenGo_APPS_MENU_CONFIG")); p != "" {
		return p
	}
	return filepath.Join(".kaizengo", "apps-menu.json")
}

func normalizeAppsMenuSettings(in AppsMenuSettings) (AppsMenuSettings, error) {
	out := AppsMenuSettings{
		Layout:  strings.ToLower(strings.TrimSpace(in.Layout)),
		Columns: in.Columns,
	}
	if out.Layout == "" {
		out.Layout = AppsMenuLayoutColumns
	}
	switch out.Layout {
	case AppsMenuLayoutColumns, AppsMenuLayoutSections:
	default:
		return AppsMenuSettings{}, fmt.Errorf("layout must be %q or %q", AppsMenuLayoutColumns, AppsMenuLayoutSections)
	}
	if out.Columns == 0 {
		out.Columns = DefaultAppsMenuColumns
	}
	if out.Columns < 1 || out.Columns > 4 {
		return AppsMenuSettings{}, fmt.Errorf("columns must be between 1 and 4")
	}
	out.CategoryOrder = normalizeMenuLabels(in.CategoryOrder)
	out.HiddenApps = normalizeMenuLabels(in.HiddenApps)
	for _, name := range out.HiddenApps {
		if !appsMenuNameRe.MatchString(name) {
			return AppsMenuSettings{}, fmt.Errorf("invalid app name %q in hiddenApps", name)
		}
	}
	return out, nil
}

func normalizeMenuLabels(raw []string) []string {
	if len(raw) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(raw))
	seen := make(map[string]struct{}, len(raw))
	for _, item := range raw {
		value := strings.TrimSpace(item)
		if value == "" {
			continue
		}
		key := strings.ToLower(value)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, value)
	}
	return out
}

func readAppsMenuLocked() (AppsMenuSettings, error) {
	raw, err := os.ReadFile(appsMenuConfigPath())
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return DefaultAppsMenu(), nil
		}
		return AppsMenuSettings{}, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return DefaultAppsMenu(), nil
	}
	var stored AppsMenuSettings
	if err := json.Unmarshal(raw, &stored); err != nil {
		return AppsMenuSettings{}, fmt.Errorf("read apps menu settings: %w", err)
	}
	return normalizeAppsMenuSettings(stored)
}

func writeAppsMenuLocked(settings AppsMenuSettings) error {
	path := appsMenuConfigPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// AppsMenu returns the persisted apps menu settings, or defaults when the file
// is missing or invalid.
func AppsMenu() AppsMenuSettings {
	appsMenuMu.RLock()
	defer appsMenuMu.RUnlock()
	settings, err := readAppsMenuLocked()
	if err != nil {
		return DefaultAppsMenu()
	}
	return settings
}

// UpdateAppsMenu validates and persists apps menu settings.
func UpdateAppsMenu(in AppsMenuSettings) (AppsMenuSettings, error) {
	settings, err := normalizeAppsMenuSettings(in)
	if err != nil {
		return AppsMenuSettings{}, err
	}
	appsMenuMu.Lock()
	defer appsMenuMu.Unlock()
	if err := writeAppsMenuLocked(settings); err != nil {
		return AppsMenuSettings{}, err
	}
	return settings, nil
}
