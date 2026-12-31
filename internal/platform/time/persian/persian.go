package persian

import (
	"fmt"
	gotime "time"

	ptime "kaizengo/internal/platform/time"
)

func init() {
	ptime.Register(calendar{})
}

type calendar struct{}

func (calendar) ID() string   { return "persian" }
func (calendar) Name() string { return "Persian (Jalali)" }

func (calendar) Format(t gotime.Time) string {
	d := calendar{}.FromGregorian(ptime.Date{Year: t.Year(), Month: int(t.Month()), Day: t.Day()})
	return fmt.Sprintf("%04d/%02d/%02d %02d:%02d:%02d %s",
		d.Year, d.Month, d.Day, t.Hour(), t.Minute(), t.Second(), t.Format("MST"))
}

func (calendar) FromGregorian(g ptime.Date) ptime.Date {
	y, m, d := toJalali(g.Year, g.Month, g.Day)
	return ptime.Date{Year: y, Month: m, Day: d}
}

func (calendar) ToGregorian(d ptime.Date) ptime.Date {
	y, m, day := toGregorian(d.Year, d.Month, d.Day)
	return ptime.Date{Year: y, Month: m, Day: day}
}

func (c calendar) DaysInMonth(year, month int) int {
	if month <= 6 {
		return 31
	}
	if month <= 11 {
		return 30
	}
	if isLeapYear(year) {
		return 30
	}
	return 29
}

func isLeapYear(jy int) bool {
	years := jy - 979
	rem := ((years % 33) + 33) % 33
	return rem%4 == 0 && rem != 32
}

// toJalali converts Gregorian y/m/d to Jalali (algorithm from common public domain sources).
func toJalali(gy, gm, gd int) (jy, jm, jd int) {
	gy2 := gy - 1600
	gm2 := gm - 1
	gd2 := gd - 1

	gDayNo := 365*gy2 + (gy2+3)/4 - (gy2+99)/100 + (gy2+399)/400
	for i := 0; i < gm2; i++ {
		gDayNo += gregorianMonthDays[i]
	}
	if gm2 > 1 && ((gy%4 == 0 && gy%100 != 0) || gy%400 == 0) {
		gDayNo++
	}
	gDayNo += gd2

	jDayNo := gDayNo - 79
	jNp := jDayNo / 12053
	jDayNo %= 12053
	jy = 979 + 33*jNp + 4*(jDayNo/1461)
	jDayNo %= 1461

	if jDayNo >= 366 {
		jy += (jDayNo - 1) / 365
		jDayNo = (jDayNo - 1) % 365
	}

	var i int
	for i = 0; i < 11 && jDayNo >= jalaliMonthDays[i]; i++ {
		jDayNo -= jalaliMonthDays[i]
	}
	jm = i + 1
	jd = jDayNo + 1
	return jy, jm, jd
}

// toGregorian is the inverse of toJalali, anchored at 1600-01-01 Gregorian.
func toGregorian(jy, jm, jd int) (gy, gm, gd int) {
	years := jy - 979
	cycles := years / 33
	remYears := years % 33
	days := cycles*12053 + remYears*365 + (remYears+3)/4
	for i := 1; i < jm && i <= 11; i++ {
		days += jalaliMonthDays[i-1]
	}
	days += jd - 1
	// 1600-01-01 + (days + 79) days. Jalali epoch offset matches toJalali's -79.
	t := gotime.Date(1600, 1, 1, 0, 0, 0, 0, gotime.UTC).AddDate(0, 0, days+79)
	return t.Year(), int(t.Month()), t.Day()
}

var gregorianMonthDays = [...]int{31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31}
var jalaliMonthDays = [...]int{31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29}
