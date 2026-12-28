package forms

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"kaizengo/internal/runtime/engine"
)

// --- loosely typed record helpers (pgx returns mixed numeric/string types) ---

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

func toFloat64(v any) float64 {
	switch n := v.(type) {
	case nil:
		return 0
	case int:
		return float64(n)
	case int32:
		return float64(n)
	case int64:
		return float64(n)
	case float32:
		return float64(n)
	case float64:
		return n
	case json.Number:
		out, _ := n.Float64()
		return out
	case string:
		out, _ := strconv.ParseFloat(strings.TrimSpace(n), 64)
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

// Datetime fields are TEXT columns in the engine: values arrive as RFC3339,
// Go's Time.String() form, Postgres text, or datetime-local input depending
// on the writer. Parse leniently; handlers write RFC3339 going forward.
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

// answersMap normalizes a stored json value into a plain map.
func answersMap(v any) map[string]any {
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

func stringList(v any) []string {
	switch a := v.(type) {
	case []string:
		return a
	case []any:
		out := make([]string, 0, len(a))
		for _, item := range a {
			if s, ok := item.(string); ok && s != "" {
				out = append(out, s)
			}
		}
		return out
	case string:
		if a == "" {
			return nil
		}
		return []string{a}
	}
	return nil
}
