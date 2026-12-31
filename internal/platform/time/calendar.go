package time

import (
	"fmt"
	"sort"
	"strings"
	"sync"
	gotime "time"
)

// Date is a calendar-neutral civil date (year/month/day in the calendar's own
// era and month numbering).
type Date struct {
	Year  int
	Month int
	Day   int
}

// Calendar is a platform calendar adapter. Canonical timestamps stay Gregorian
// UTC instants; adapters translate civil dates and format displays. Adding a
// calendar means implementing this interface and calling Register in init; no
// domain models or query code need to change.
type Calendar interface {
	ID() string
	Name() string
	Format(t gotime.Time) string
	// FromGregorian converts a Gregorian civil date into this calendar.
	FromGregorian(g Date) Date
	// ToGregorian converts a date in this calendar back to Gregorian.
	ToGregorian(d Date) Date
	// DaysInMonth returns the number of days in the calendar month (1-based).
	DaysInMonth(year, month int) int
}

var (
	mu      sync.RWMutex
	cals    = map[string]Calendar{}
	aliases = map[string]string{"jalali": "persian", "shamsi": "persian"}
	enabled = map[string]bool{}
)

// Register adds a calendar adapter. Panics on duplicate IDs. Newly registered
// calendars are enabled by default until explicitly disabled.
func Register(c Calendar) {
	if c == nil || strings.TrimSpace(c.ID()) == "" {
		panic("platform/time: calendar requires a non-empty ID")
	}
	mu.Lock()
	defer mu.Unlock()
	if _, ok := cals[c.ID()]; ok {
		panic(fmt.Sprintf("platform/time: duplicate calendar %q", c.ID()))
	}
	cals[c.ID()] = c
	enabled[c.ID()] = true
}

// Resolve normalizes a calendar id/alias to the canonical registered ID.
func Resolve(id string) string {
	id = strings.ToLower(strings.TrimSpace(id))
	mu.RLock()
	defer mu.RUnlock()
	if target, ok := aliases[id]; ok {
		id = target
	}
	return id
}

// Get returns a calendar by ID or alias.
func Get(id string) (Calendar, bool) {
	if strings.TrimSpace(id) == "" {
		id = "gregorian"
	}
	id = Resolve(id)
	mu.RLock()
	defer mu.RUnlock()
	c, ok := cals[id]
	return c, ok
}

// List returns registered calendars sorted by ID.
func List() []Calendar {
	mu.RLock()
	defer mu.RUnlock()
	out := make([]Calendar, 0, len(cals))
	for _, c := range cals {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID() < out[j].ID() })
	return out
}

// Enabled reports whether a calendar is enabled for display and derived data.
func Enabled(id string) bool {
	id = Resolve(id)
	mu.RLock()
	defer mu.RUnlock()
	return enabled[id]
}

// SetEnabled enables or disables a registered calendar. Gregorian cannot be
// disabled because it is the canonical storage calendar.
func SetEnabled(id string, on bool) error {
	id = Resolve(id)
	mu.Lock()
	defer mu.Unlock()
	if _, ok := cals[id]; !ok {
		return fmt.Errorf("unknown calendar %q", id)
	}
	if id == "gregorian" && !on {
		return fmt.Errorf("gregorian calendar cannot be disabled")
	}
	enabled[id] = on
	return nil
}

// EnabledCalendars returns enabled calendars sorted by ID.
func EnabledCalendars() []Calendar {
	mu.RLock()
	defer mu.RUnlock()
	out := make([]Calendar, 0, len(cals))
	for id, c := range cals {
		if enabled[id] {
			out = append(out, c)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID() < out[j].ID() })
	return out
}

// EnabledIDs returns the IDs of enabled calendars, sorted.
func EnabledIDs() []string {
	cals := EnabledCalendars()
	out := make([]string, len(cals))
	for i, c := range cals {
		out[i] = c.ID()
	}
	return out
}

// Format formats t with the given calendar ID (default gregorian).
func Format(calendarID string, t gotime.Time) (string, error) {
	c, ok := Get(calendarID)
	if !ok {
		return "", fmt.Errorf("unknown calendar %q", calendarID)
	}
	return c.Format(t), nil
}

// DateOf returns the civil date of t in loc (default UTC) in the given calendar.
func DateOf(calendarID string, t gotime.Time, loc *gotime.Location) (Date, error) {
	c, ok := Get(calendarID)
	if !ok {
		return Date{}, fmt.Errorf("unknown calendar %q", calendarID)
	}
	if loc == nil {
		loc = gotime.UTC
	}
	local := t.In(loc)
	return c.FromGregorian(Date{Year: local.Year(), Month: int(local.Month()), Day: local.Day()}), nil
}

// Location loads an IANA timezone name, defaulting empty to UTC.
func Location(name string) (*gotime.Location, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return gotime.UTC, nil
	}
	return gotime.LoadLocation(name)
}
