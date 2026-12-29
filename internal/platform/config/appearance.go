package config

import "strings"

const (
	MenuDisplayTop     = "top"
	MenuDisplaySidebar = "sidebar"
	DefaultMenuDisplay = MenuDisplayTop
	DefaultTheme       = "modern-dark"
)

var validThemes = []string{"carbon", "carbon-dark", "kaizen", "modern", "modern-dark"}

var (
	menuDisplay = DefaultMenuDisplay
	theme       = DefaultTheme
)

// ValidMenuDisplay reports whether value is a supported app menu placement.
func ValidMenuDisplay(value string) bool {
	switch strings.TrimSpace(value) {
	case MenuDisplayTop, MenuDisplaySidebar:
		return true
	default:
		return false
	}
}

// ValidTheme reports whether value is a supported UI theme id.
func ValidTheme(value string) bool {
	value = strings.TrimSpace(value)
	for _, id := range validThemes {
		if value == id {
			return true
		}
	}
	return false
}

// MenuDisplay returns the platform default app menu placement.
func MenuDisplay() string {
	mu.RLock()
	defer mu.RUnlock()
	return menuDisplay
}

// SetMenuDisplay sets the platform default app menu placement.
func SetMenuDisplay(value string) {
	value = strings.TrimSpace(value)
	if !ValidMenuDisplay(value) {
		return
	}
	mu.Lock()
	defer mu.Unlock()
	menuDisplay = value
}

// Theme returns the platform default UI theme id.
func Theme() string {
	mu.RLock()
	defer mu.RUnlock()
	return theme
}

// SetTheme sets the platform default UI theme id.
func SetTheme(value string) {
	value = strings.TrimSpace(value)
	if !ValidTheme(value) {
		return
	}
	mu.Lock()
	defer mu.Unlock()
	theme = value
}

// ThemeIDs returns a copy of the supported theme ids.
func ThemeIDs() []string {
	return append([]string(nil), validThemes...)
}
