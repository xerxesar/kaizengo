package appspec

import (
	"testing"
	"time"
)

func TestParseCronWeekday(t *testing.T) {
	c, err := ParseCron("0 9 * * 1-5")
	if err != nil {
		t.Fatal(err)
	}
	mon := time.Date(2026, 12, 7, 9, 0, 0, 0, time.UTC) // Monday
	if !c.Match(mon) {
		t.Fatal("monday 09:00 should match")
	}
	if c.Match(mon.Add(time.Minute)) {
		t.Fatal("09:01 should not match")
	}
	sun := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	if c.Match(sun) {
		t.Fatal("sunday should not match 1-5")
	}
	next := c.Next(time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)) // Friday 10:00
	want := time.Date(2026, 12, 7, 9, 0, 0, 0, time.UTC)
	if !next.Equal(want) {
		t.Fatalf("next = %s, want %s", next, want)
	}
}

func TestParseCronRejects(t *testing.T) {
	for _, expr := range []string{"", "* * *", "60 * * * *", "0 9 * *"} {
		if _, err := ParseCron(expr); err == nil {
			t.Fatalf("expected error for %q", expr)
		}
	}
}
