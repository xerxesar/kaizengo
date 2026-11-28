package workflow

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"kaizengo/packages/sdk-go/appspec"
)

func evalCondition(spec appspec.WorkflowStepSpec, input map[string]any, outputs map[string]map[string]any) (bool, error) {
	left, err := resolveValue(strings.TrimSpace(spec.Field), input, outputs)
	if err != nil {
		return false, err
	}
	rightRaw := strings.TrimSpace(spec.Value)
	var right any
	if strings.HasPrefix(rightRaw, "$.") {
		right, err = resolveValue(rightRaw, input, outputs)
		if err != nil {
			return false, err
		}
	} else {
		right = rightRaw
	}
	return compare(left, strings.ToLower(strings.TrimSpace(spec.Op)), right)
}

func resolveValue(path string, input map[string]any, outputs map[string]map[string]any) (any, error) {
	if !strings.HasPrefix(path, "$.") {
		return path, nil
	}
	return lookup(path, input, outputs)
}

func compare(left any, op string, right any) (bool, error) {
	switch op {
	case "eq", "=", "==":
		return fmt.Sprint(left) == fmt.Sprint(right), nil
	case "neq", "!=", "<>":
		return fmt.Sprint(left) != fmt.Sprint(right), nil
	case "gt", ">":
		cmp, err := numericCmp(left, right)
		return cmp > 0, err
	case "gte", ">=":
		cmp, err := numericCmp(left, right)
		return cmp >= 0, err
	case "lt", "<":
		cmp, err := numericCmp(left, right)
		return cmp < 0, err
	case "lte", "<=":
		cmp, err := numericCmp(left, right)
		return cmp <= 0, err
	default:
		return false, fmt.Errorf("unknown op %q", op)
	}
}

func numericCmp(left, right any) (int, error) {
	lf, lok := toFloat(left)
	rf, rok := toFloat(right)
	if !lok || !rok {
		return 0, fmt.Errorf("numeric compare needs numbers (got %T and %T)", left, right)
	}
	if lf < rf {
		return -1, nil
	}
	if lf > rf {
		return 1, nil
	}
	return 0, nil
}

func toFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case int32:
		return float64(n), true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
		return f, err == nil
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	default:
		f, err := strconv.ParseFloat(fmt.Sprint(v), 64)
		return f, err == nil
	}
}