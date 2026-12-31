package engine

import (
	"testing"

	"kaizengo/internal/domain/appspec"
	ptime "kaizengo/internal/platform/time"
	_ "kaizengo/internal/platform/time/persian"
)

func TestCalendarDerivedValue(t *testing.T) {
	cal, ok := ptime.Get("persian")
	if !ok {
		t.Fatal("persian calendar not registered")
	}
	dateField := appspec.FieldSpec{Name: "dueOn", Type: appspec.TypeDate}
	if got := calendarDerivedValue(dateField, "2026-12-31", cal, "UTC"); got != "1405-10-10" {
		t.Fatalf("date derived = %q", got)
	}
	dtField := appspec.FieldSpec{Name: "dueAt", Type: appspec.TypeDatetime}
	// New Year's Eve in Tehran is already the next Persian day compared with UTC.
	if got := calendarDerivedValue(dtField, "2026-12-31T21:00:00Z", cal, "Asia/Tehran"); got != "1405-10-11" {
		t.Fatalf("datetime Tehran derived = %q", got)
	}
	if got := calendarDerivedValue(dtField, "2026-12-31T21:00:00Z", cal, "UTC"); got != "1405-10-10" {
		t.Fatalf("datetime UTC derived = %q", got)
	}
}

func TestCalendarColumnNaming(t *testing.T) {
	f := appspec.FieldSpec{Name: "dueAt", Type: appspec.TypeDatetime}
	if got := calendarColumn(f, "persian"); got != "due_at__cal_persian" {
		t.Fatalf("column = %q", got)
	}
}
