package appspec

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Cron is a 5-field schedule in UTC: minute hour day-of-month month day-of-week.
// Day-of-week is 0–6 (Sunday is 0). 7 is accepted as Sunday.
// When both day-of-month and day-of-week are restricted, a day matches either one.
type Cron struct {
	min   cronField
	hour  cronField
	dom   cronField
	month cronField
	dow   cronField
}

type cronField struct {
	lo, hi int
	set    [60]bool
}

// ParseCron parses a 5-field cron expression.
func ParseCron(expr string) (Cron, error) {
	fields := strings.Fields(strings.TrimSpace(expr))
	if len(fields) != 5 {
		return Cron{}, fmt.Errorf("schedule %q: want 5 fields (minute hour day month weekday)", expr)
	}
	var c Cron
	var err error
	if c.min, err = parseCronField(fields[0], 0, 59, false); err != nil {
		return Cron{}, fmt.Errorf("schedule minute: %w", err)
	}
	if c.hour, err = parseCronField(fields[1], 0, 23, false); err != nil {
		return Cron{}, fmt.Errorf("schedule hour: %w", err)
	}
	if c.dom, err = parseCronField(fields[2], 1, 31, false); err != nil {
		return Cron{}, fmt.Errorf("schedule day: %w", err)
	}
	if c.month, err = parseCronField(fields[3], 1, 12, false); err != nil {
		return Cron{}, fmt.Errorf("schedule month: %w", err)
	}
	if c.dow, err = parseCronField(fields[4], 0, 7, true); err != nil {
		return Cron{}, fmt.Errorf("schedule weekday: %w", err)
	}
	return c, nil
}

// ValidateSchedule reports whether expr is a 5-field cron.
func ValidateSchedule(expr string) error {
	_, err := ParseCron(expr)
	return err
}

// Match reports whether t (in UTC) is one of the schedule's minutes.
func (c Cron) Match(t time.Time) bool {
	t = t.UTC()
	if !c.min.has(t.Minute()) || !c.hour.has(t.Hour()) || !c.month.has(int(t.Month())) {
		return false
	}
	domAny := c.dom.all()
	dowAny := c.dow.all()
	dom := c.dom.has(t.Day())
	dow := c.dow.has(int(t.Weekday()))
	switch {
	case domAny && dowAny:
		return true
	case domAny:
		return dow
	case dowAny:
		return dom
	default:
		return dom || dow
	}
}

// Next returns the soonest minute strictly after t that matches.
func (c Cron) Next(after time.Time) time.Time {
	t := after.UTC().Truncate(time.Minute).Add(time.Minute)
	limit := 366 * 24 * 60
	for i := 0; i < limit; i++ {
		if c.Match(t) {
			return t
		}
		t = t.Add(time.Minute)
	}
	return t
}

func (f cronField) has(v int) bool {
	if v < 0 || v >= len(f.set) {
		return false
	}
	return f.set[v]
}

func (f cronField) all() bool {
	for v := f.lo; v <= f.hi; v++ {
		if !f.set[v] {
			return false
		}
	}
	return true
}

func parseCronField(raw string, lo, hi int, dow bool) (cronField, error) {
	f := cronField{lo: lo, hi: hi}
	if dow {
		f.hi = 6
	}
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			return cronField{}, fmt.Errorf("empty list item")
		}
		step := 1
		body := part
		if left, right, ok := strings.Cut(part, "/"); ok {
			body = left
			n, err := strconv.Atoi(right)
			if err != nil || n <= 0 {
				return cronField{}, fmt.Errorf("invalid step %q", part)
			}
			step = n
		}
		start, end := lo, hi
		switch {
		case body == "*":
		case strings.Contains(body, "-"):
			a, b, ok := strings.Cut(body, "-")
			if !ok {
				return cronField{}, fmt.Errorf("invalid range %q", part)
			}
			var err error
			start, err = strconv.Atoi(a)
			if err != nil {
				return cronField{}, fmt.Errorf("invalid range %q", part)
			}
			end, err = strconv.Atoi(b)
			if err != nil || end < start {
				return cronField{}, fmt.Errorf("invalid range %q", part)
			}
		default:
			n, err := strconv.Atoi(body)
			if err != nil {
				return cronField{}, fmt.Errorf("invalid value %q", part)
			}
			start, end = n, n
		}
		if start < lo || end > hi {
			return cronField{}, fmt.Errorf("%q is outside %d-%d", part, lo, hi)
		}
		for v := start; v <= end; v += step {
			n := v
			if dow && n == 7 {
				n = 0
			}
			if dow && (n < 0 || n > 6) {
				return cronField{}, fmt.Errorf("%q is outside 0-7", part)
			}
			f.set[n] = true
		}
	}
	return f, nil
}
