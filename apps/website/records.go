package website

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/runtime/engine"
)

func toInt64(v any) int64 {
	switch n := v.(type) {
	case nil:
		return 0
	case int:
		return int64(n)
	case int32:
		return int64(n)
	case int64:
		return n
	case float32:
		return int64(n)
	case float64:
		return int64(n)
	case json.Number:
		out, _ := n.Int64()
		return out
	case string:
		out, _ := strconv.ParseInt(strings.TrimSpace(n), 10, 64)
		return out
	}
	return 0
}

func recString(rec engine.Record, key string) string {
	if rec == nil {
		return ""
	}
	if s, ok := rec[key].(string); ok {
		return s
	}
	if rec[key] == nil {
		return ""
	}
	return fmt.Sprint(rec[key])
}

func recBool(rec engine.Record, key string) bool {
	if rec == nil {
		return false
	}
	if b, ok := rec[key].(bool); ok {
		return b
	}
	return false
}

func recInt64(rec engine.Record, key string) int64 {
	if rec == nil {
		return 0
	}
	return toInt64(rec[key])
}

var timeLayouts = []string{
	time.RFC3339Nano,
	"2006-01-02 15:04:05.999999999 -0700 MST",
	"2006-01-02 15:04:05.999999999Z07:00",
	"2006-01-02 15:04:05.999999999Z07",
	"2006-01-02 15:04:05.999999999",
	"2006-01-02T15:04:05",
	"2006-01-02T15:04",
}

func recTime(rec engine.Record, key string) (time.Time, bool) {
	if rec == nil {
		return time.Time{}, false
	}
	switch v := rec[key].(type) {
	case time.Time:
		return v, !v.IsZero()
	case string:
		s := strings.TrimSpace(v)
		for _, layout := range timeLayouts {
			if t, err := time.Parse(layout, s); err == nil {
				return t, true
			}
		}
	}
	return time.Time{}, false
}

func jsonMap(v any) map[string]any {
	switch a := v.(type) {
	case map[string]any:
		return a
	case []byte:
		out := map[string]any{}
		_ = json.Unmarshal(a, &out)
		return out
	case string:
		out := map[string]any{}
		_ = json.Unmarshal([]byte(a), &out)
		return out
	}
	return map[string]any{}
}

func jsonString(v any) string {
	switch a := v.(type) {
	case string:
		return a
	case []byte:
		return string(a)
	default:
		b, _ := json.Marshal(v)
		return string(b)
	}
}
