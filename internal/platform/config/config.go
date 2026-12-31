package config

import (
	"strings"
	"sync"
	gotime "time"
)

// Process-wide platform/core settings (mutable at runtime via the settings app).
var (
	mu sync.RWMutex

	defaultCalendar = "gregorian"
	defaultTimezone = "UTC"
	shellTitle      = "KaizenGo"
)

func DefaultCalendar() string {
	mu.RLock()
	defer mu.RUnlock()
	return defaultCalendar
}

func SetDefaultCalendar(id string) {
	mu.Lock()
	defer mu.Unlock()
	if id != "" {
		defaultCalendar = id
	}
}

func DefaultTimezone() string {
	mu.RLock()
	defer mu.RUnlock()
	return defaultTimezone
}

// SetDefaultTimezone validates an IANA timezone name (or "UTC") before storing it.
func SetDefaultTimezone(name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "UTC"
	}
	if _, err := gotime.LoadLocation(name); err != nil {
		return err
	}
	mu.Lock()
	defer mu.Unlock()
	defaultTimezone = name
	return nil
}

func ShellTitle() string {
	mu.RLock()
	defer mu.RUnlock()
	return shellTitle
}

func SetShellTitle(title string) {
	mu.Lock()
	defer mu.Unlock()
	if title != "" {
		shellTitle = title
	}
}
