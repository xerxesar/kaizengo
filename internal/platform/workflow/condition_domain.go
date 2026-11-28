package workflow

import (
	"encoding/json"
	"fmt"
	"strings"

	"kaizengo/packages/sdk-go/appspec"
)

func evalConditionStep(spec appspec.WorkflowStepSpec, input map[string]any, outputs map[string]map[string]any) (bool, error) {
	if spec.Criteria.Active() {
		ok, err := evalWorkflowCriteria(spec.Criteria.Raw(), input, outputs)
		if err != nil {
			return false, err
		}
		return ok, nil
	}
	return evalCondition(spec, input, outputs)
}

func evalWorkflowCriteria(raw json.RawMessage, input map[string]any, outputs map[string]map[string]any) (bool, error) {
	var nodes []any
	if err := json.Unmarshal(raw, &nodes); err != nil {
		return false, fmt.Errorf("criteria: %w", err)
	}
	if len(nodes) == 0 {
		return false, fmt.Errorf("criteria: empty")
	}
	ok, _, err := evalDomainOne(nodes, 0, input, outputs)
	return ok, err
}

func evalDomainOne(nodes []any, i int, input map[string]any, outputs map[string]map[string]any) (bool, int, error) {
	if i >= len(nodes) {
		return false, i, fmt.Errorf("criteria: unexpected end")
	}
	node := nodes[i]
	switch v := node.(type) {
	case string:
		switch v {
		case "&":
			left, ni, err := evalDomainOne(nodes, i+1, input, outputs)
			if err != nil {
				return false, ni, err
			}
			right, nj, err := evalDomainOne(nodes, ni, input, outputs)
			return left && right, nj, err
		case "|":
			left, ni, err := evalDomainOne(nodes, i+1, input, outputs)
			if err != nil {
				return false, ni, err
			}
			right, nj, err := evalDomainOne(nodes, ni, input, outputs)
			return left || right, nj, err
		case "!":
			child, ni, err := evalDomainOne(nodes, i+1, input, outputs)
			return !child, ni, err
		default:
			return false, i, fmt.Errorf("criteria: unknown operator %q", v)
		}
	case []any:
		ok, err := evalCriteriaLeaf(v, input, outputs)
		return ok, i + 1, err
	default:
		return false, i, fmt.Errorf("criteria: invalid node %T", node)
	}
}

func evalCriteriaLeaf(leaf []any, input map[string]any, outputs map[string]map[string]any) (bool, error) {
	if len(leaf) < 2 {
		return false, fmt.Errorf("criteria: leaf too short")
	}
	field, _ := leaf[0].(string)
	op, _ := leaf[1].(string)
	var right any
	if len(leaf) >= 3 {
		right = leaf[2]
	}
	left, err := resolveCriteriaField(field, input, outputs)
	if err != nil {
		return false, err
	}
	if s, ok := right.(string); ok && strings.HasPrefix(strings.TrimSpace(s), "$.") {
		right, err = resolveValue(s, input, outputs)
		if err != nil {
			return false, err
		}
	}
	return evalCriteriaCompare(left, op, right)
}

func resolveCriteriaField(field string, input map[string]any, outputs map[string]map[string]any) (any, error) {
	field = strings.TrimSpace(field)
	if field == "" {
		return nil, fmt.Errorf("criteria: empty field")
	}
	if strings.HasPrefix(field, "$.") {
		return resolveValue(field, input, outputs)
	}
	return resolveValue("$.input."+field, input, outputs)
}

func evalCriteriaCompare(left any, op string, right any) (bool, error) {
	op = strings.ToLower(strings.TrimSpace(op))
	switch op {
	case "is set":
		return left != nil && fmt.Sprint(left) != "", nil
	case "is not set":
		return left == nil || fmt.Sprint(left) == "", nil
	case "ilike", "like":
		ls := strings.ToLower(fmt.Sprint(left))
		pat := strings.ToLower(strings.Trim(fmt.Sprint(right), "%"))
		return strings.Contains(ls, pat), nil
	case "in", "not in":
		return false, fmt.Errorf("criteria: op %q not supported in workflows yet", op)
	default:
		mapped := mapDomainOp(op)
		return compare(left, mapped, right)
	}
}

func mapDomainOp(op string) string {
	switch strings.ToLower(strings.TrimSpace(op)) {
	case ">":
		return "gt"
	case ">=":
		return "gte"
	case "<":
		return "lt"
	case "<=":
		return "lte"
	case "=":
		return "eq"
	case "!=", "<>":
		return "neq"
	default:
		return strings.ToLower(strings.TrimSpace(op))
	}
}