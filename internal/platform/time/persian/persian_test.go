package persian

import (
	"testing"

	ptime "kaizengo/internal/platform/time"
)

func TestRoundTripKnownDates(t *testing.T) {
	c := calendar{}
	cases := []struct {
		g, j ptime.Date
	}{
		{ptime.Date{Year: 2026, Month: 12, Day: 31}, ptime.Date{Year: 1405, Month: 10, Day: 10}},
		{ptime.Date{Year: 2024, Month: 3, Day: 20}, ptime.Date{Year: 1403, Month: 1, Day: 1}},
		{ptime.Date{Year: 2025, Month: 3, Day: 20}, ptime.Date{Year: 1403, Month: 12, Day: 30}},
		{ptime.Date{Year: 2000, Month: 1, Day: 1}, ptime.Date{Year: 1378, Month: 10, Day: 11}},
	}
	for _, tc := range cases {
		if got := c.FromGregorian(tc.g); got != tc.j {
			t.Fatalf("FromGregorian(%v) = %v, want %v", tc.g, got, tc.j)
		}
		if got := c.ToGregorian(tc.j); got != tc.g {
			t.Fatalf("ToGregorian(%v) = %v, want %v", tc.j, got, tc.g)
		}
	}
}

func TestLeapYearDaysInMonth(t *testing.T) {
	c := calendar{}
	if got := c.DaysInMonth(1403, 12); got != 30 {
		t.Fatalf("1403 Esfand days = %d, want 30", got)
	}
	if got := c.DaysInMonth(1404, 12); got != 29 {
		t.Fatalf("1404 Esfand days = %d, want 29", got)
	}
}
