package job

import (
	"time"

	"kaizengo/internal/domain/appspec"
)

// advance walks a cron from the stored due time up to now.
// A time inside Grace is due and should run. Older times are missed.
func advance(c appspec.Cron, next, now time.Time) (missed []time.Time, due *time.Time, following time.Time) {
	t := next.UTC()
	now = now.UTC()
	for i := 0; i < 366*24*60 && !t.After(now); i++ {
		if now.Sub(t) <= Grace {
			slot := t
			return missed, &slot, c.Next(t)
		}
		if len(missed) < MissedCap {
			missed = append(missed, t)
		}
		nxt := c.Next(t)
		if !nxt.After(t) {
			break
		}
		t = nxt
	}
	if t.After(now) {
		return missed, nil, t
	}
	return missed, nil, c.Next(now)
}
