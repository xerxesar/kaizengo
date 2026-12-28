package forms

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"kaizengo/internal/runtime/engine"
)

// Dynamic form calculations.
//
// A form definition may carry a `calculations` array (top-level JSON next to
// `pages`):
//
//	[{"key": "PRICE_EST", "label": "Price estimate", "baseValue": 250000000,
//	  "format": "currency", "primary": true}]
//
// Calculation kinds:
//   - Value calculation (no expression): starts at `baseValue` and is changed
//     by option effects. A choice may carry `effects`:
//     [{"calculation": "PRICE_EST", "operation": "add", "value": 40000000}]
//     Operations: add, subtract, reset (sets the value to 0). Effects apply
//     in question/choice definition order when their choice is selected.
//   - Formula calculation (`expression` set): derived from other calculation
//     keys, question keys and functions. Effects targeting formula
//     calculations are ignored.
//
// Expressions are evaluated both here (authoritative values on save/approve)
// and in the browser (apps/forms/ui/calculator.ts, live values while filling).
// Keep the two evaluators in sync. Supported syntax:
//   - literals: numbers, 'single'/"double" quoted strings, true/false
//   - identifiers: question keys, calculation keys
//   - operators: + - * / %, = == != <> < <= > >=, && and, || or, !/not, ()
//   - functions: has(q, value), count(q), sum(...), max(...), min(...),
//     abs(x), round(x[, digits]), floor(x), ceil(x), len(text), number(x),
//     iif(cond, a, b)
//
// `total` (the stored response column) is the value of the `primary`
// calculation, else the one keyed `total`, else the first calculation. Forms
// with no calculations store 0.

type calculationSpec struct {
	Key        string  `json:"key"`
	Label      string  `json:"label"`
	Expression string  `json:"expression"`
	Format     string  `json:"format"`
	Primary    bool    `json:"primary"`
	BaseValue  float64 `json:"baseValue"`
}

type choiceEffect struct {
	Calculation string
	Operation   string
	Value       float64
}

func parseCalculations(raw any) []calculationSpec {
	root, ok := definitionValue(raw).(map[string]any)
	if !ok {
		return nil
	}
	items, _ := root["calculations"].([]any)
	out := make([]calculationSpec, 0, len(items))
	for _, item := range items {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		rec := engine.Record(m)
		key := strings.TrimSpace(recString(rec, "key"))
		if key == "" {
			continue
		}
		label := strings.TrimSpace(recString(rec, "label"))
		if label == "" {
			label = key
		}
		out = append(out, calculationSpec{
			Key:        key,
			Label:      label,
			Expression: strings.TrimSpace(recString(rec, "expression")),
			Format:     strings.TrimSpace(recString(rec, "format")),
			Primary:    recBool(rec, "primary"),
			BaseValue:  toFloat64(m["baseValue"]),
		})
	}
	return out
}

// --- evaluator ---

type calcEnv struct {
	answers   map[string]any
	questions map[string]formQuestion
	calcs     map[string]calculationSpec
	acc       map[string]float64
	values    map[string]float64
	visiting  map[string]bool
}

func evaluateFormCalculations(
	questions []formQuestion,
	calcs []calculationSpec,
	answers map[string]any,
) (int64, map[string]float64, []string) {
	if len(calcs) == 0 {
		return 0, map[string]float64{}, nil
	}

	env := &calcEnv{
		answers:   answers,
		questions: map[string]formQuestion{},
		calcs:     map[string]calculationSpec{},
		acc:       map[string]float64{},
		values:    map[string]float64{},
		visiting:  map[string]bool{},
	}
	for _, q := range questions {
		env.questions[q.Key] = q
	}
	for _, c := range calcs {
		env.calcs[c.Key] = c
		env.acc[c.Key] = c.BaseValue
	}

	// Apply selected option effects in definition order.
	for _, q := range questions {
		if q.Type != "choice_single" && q.Type != "choice_multi" {
			continue
		}
		for _, choice := range q.Choices {
			if !choiceSelected(q.Type, answers[q.Key], choice.Value) {
				continue
			}
			for _, effect := range choice.Effects {
				target, ok := env.calcs[effect.Calculation]
				if !ok || target.Expression != "" {
					continue
				}
				switch strings.ToLower(strings.TrimSpace(effect.Operation)) {
				case "add":
					env.acc[effect.Calculation] += effect.Value
				case "subtract":
					env.acc[effect.Calculation] -= effect.Value
				case "reset":
					env.acc[effect.Calculation] = 0
				}
			}
		}
	}

	var errs []string
	for _, c := range calcs {
		if _, err := env.resolve(c.Key); err != nil {
			errs = append(errs, c.Key+": "+err.Error())
		}
	}

	primaryKey := ""
	for _, c := range calcs {
		if c.Primary {
			primaryKey = c.Key
			break
		}
	}
	if primaryKey == "" {
		if _, ok := env.calcs["total"]; ok {
			primaryKey = "total"
		} else {
			primaryKey = calcs[0].Key
		}
	}
	total := int64(math.Round(env.values[primaryKey]))
	return total, env.values, errs
}

func choiceSelected(kind string, raw any, value string) bool {
	switch kind {
	case "choice_single":
		selected, ok := choiceValueString(raw)
		return ok && selected == value
	case "choice_multi":
		for _, v := range stringListOrValues(raw) {
			if v == value {
				return true
			}
		}
	}
	return false
}

func (e *calcEnv) resolve(key string) (float64, error) {
	if v, ok := e.values[key]; ok {
		return v, nil
	}
	if e.visiting[key] {
		return 0, fmt.Errorf("circular reference to calculation %q", key)
	}
	spec, ok := e.calcs[key]
	if !ok {
		return 0, fmt.Errorf("unknown calculation %q", key)
	}
	if strings.TrimSpace(spec.Expression) == "" {
		v := e.acc[key]
		e.values[key] = v
		return v, nil
	}
	expr, err := parseCalcExpression(spec.Expression)
	if err != nil {
		return 0, fmt.Errorf("invalid formula: %w", err)
	}
	e.visiting[key] = true
	val, err := e.evalExpr(expr)
	delete(e.visiting, key)
	if err != nil {
		return 0, err
	}
	num := calcToNumber(val)
	e.values[key] = num
	return num, nil
}

func (e *calcEnv) evalExpr(node calcExpr) (any, error) {
	switch n := node.(type) {
	case calcNumberExpr:
		return n.value, nil
	case calcStringExpr:
		return n.value, nil
	case calcBoolExpr:
		return n.value, nil
	case calcIdentExpr:
		return e.evalIdent(n.name)
	case calcUnaryExpr:
		val, err := e.evalExpr(n.x)
		if err != nil {
			return nil, err
		}
		if n.op == "not" {
			return !calcTruthy(val), nil
		}
		return -calcToNumber(val), nil
	case calcBinaryExpr:
		return e.evalBinary(n)
	case calcCallExpr:
		return e.evalCall(n)
	}
	return nil, fmt.Errorf("unsupported expression")
}

func (e *calcEnv) evalIdent(name string) (any, error) {
	if q, ok := e.questions[name]; ok {
		return calcAnswerValue(q, e.answers), nil
	}
	if _, ok := e.calcs[name]; ok {
		return e.resolve(name)
	}
	return nil, fmt.Errorf("unknown variable %q", name)
}

func (e *calcEnv) evalBinary(n calcBinaryExpr) (any, error) {
	switch n.op {
	case "and":
		left, err := e.evalExpr(n.left)
		if err != nil {
			return nil, err
		}
		if !calcTruthy(left) {
			return false, nil
		}
		right, err := e.evalExpr(n.right)
		if err != nil {
			return nil, err
		}
		return calcTruthy(right), nil
	case "or":
		left, err := e.evalExpr(n.left)
		if err != nil {
			return nil, err
		}
		if calcTruthy(left) {
			return true, nil
		}
		right, err := e.evalExpr(n.right)
		if err != nil {
			return nil, err
		}
		return calcTruthy(right), nil
	}

	left, err := e.evalExpr(n.left)
	if err != nil {
		return nil, err
	}
	right, err := e.evalExpr(n.right)
	if err != nil {
		return nil, err
	}

	switch n.op {
	case "+", "-", "*", "/", "%":
		l, r := calcToNumber(left), calcToNumber(right)
		switch n.op {
		case "+":
			return l + r, nil
		case "-":
			return l - r, nil
		case "*":
			return l * r, nil
		case "/":
			if r == 0 {
				return 0.0, nil
			}
			return l / r, nil
		default:
			if r == 0 {
				return 0.0, nil
			}
			return math.Mod(l, r), nil
		}
	case "=", "==", "!=", "<>", "<", "<=", ">", ">=":
		return calcCompare(n.op, left, right), nil
	}
	return nil, fmt.Errorf("unsupported operator %q", n.op)
}

func calcCompare(op string, left, right any) bool {
	var cmp int
	if ls, lok := left.(string); lok {
		if rs, rok := right.(string); rok {
			cmp = strings.Compare(ls, rs)
			return compareResult(op, cmp)
		}
	}
	a, b := calcToNumber(left), calcToNumber(right)
	switch {
	case a < b:
		cmp = -1
	case a > b:
		cmp = 1
	}
	return compareResult(op, cmp)
}

func compareResult(op string, cmp int) bool {
	switch op {
	case "=", "==":
		return cmp == 0
	case "!=", "<>":
		return cmp != 0
	case "<":
		return cmp < 0
	case "<=":
		return cmp <= 0
	case ">":
		return cmp > 0
	case ">=":
		return cmp >= 0
	}
	return false
}

func (e *calcEnv) evalCall(call calcCallExpr) (any, error) {
	name := strings.ToLower(strings.TrimSpace(call.name))

	// iif evaluates lazily so the unused branch is never evaluated.
	if name == "iif" || name == "if" {
		if len(call.args) != 3 {
			return nil, fmt.Errorf("%s expects 3 arguments", name)
		}
		cond, err := e.evalExpr(call.args[0])
		if err != nil {
			return nil, err
		}
		if calcTruthy(cond) {
			return e.evalExpr(call.args[1])
		}
		return e.evalExpr(call.args[2])
	}

	args := make([]any, 0, len(call.args))
	for _, argExpr := range call.args {
		val, err := e.evalExpr(argExpr)
		if err != nil {
			return nil, err
		}
		args = append(args, val)
	}

	switch name {
	case "has":
		if len(args) != 2 {
			return nil, fmt.Errorf("has expects 2 arguments")
		}
		key, _ := args[0].(string)
		if _, ok := e.questions[key]; !ok {
			return nil, fmt.Errorf("has: unknown question %q", key)
		}
		return answerHas(e.answers[key], calcToString(args[1])), nil
	case "count":
		if len(args) != 1 {
			return nil, fmt.Errorf("count expects 1 argument")
		}
		key, _ := args[0].(string)
		if _, ok := e.questions[key]; !ok {
			return nil, fmt.Errorf("count: unknown question %q", key)
		}
		return float64(answerCount(e.answers[key])), nil
	case "sum":
		total := 0.0
		for _, arg := range args {
			total += calcToNumber(arg)
		}
		return total, nil
	case "max", "min":
		if len(args) == 0 {
			return nil, fmt.Errorf("%s expects at least 1 argument", name)
		}
		best := calcToNumber(args[0])
		for _, arg := range args[1:] {
			v := calcToNumber(arg)
			if (name == "max" && v > best) || (name == "min" && v < best) {
				best = v
			}
		}
		return best, nil
	case "abs":
		if len(args) != 1 {
			return nil, fmt.Errorf("abs expects 1 argument")
		}
		return math.Abs(calcToNumber(args[0])), nil
	case "floor":
		if len(args) != 1 {
			return nil, fmt.Errorf("floor expects 1 argument")
		}
		return math.Floor(calcToNumber(args[0])), nil
	case "ceil":
		if len(args) != 1 {
			return nil, fmt.Errorf("ceil expects 1 argument")
		}
		return math.Ceil(calcToNumber(args[0])), nil
	case "round":
		if len(args) < 1 || len(args) > 2 {
			return nil, fmt.Errorf("round expects 1 or 2 arguments")
		}
		digits := 0
		if len(args) == 2 {
			digits = int(calcToNumber(args[1]))
		}
		factor := math.Pow(10, float64(digits))
		return math.Round(calcToNumber(args[0])*factor) / factor, nil
	case "len":
		if len(args) != 1 {
			return nil, fmt.Errorf("len expects 1 argument")
		}
		return float64(len([]rune(calcToString(args[0])))), nil
	case "number":
		if len(args) != 1 {
			return nil, fmt.Errorf("number expects 1 argument")
		}
		return calcToNumber(args[0]), nil
	}
	return nil, fmt.Errorf("unknown function %q", call.name)
}

func calcAnswerValue(q formQuestion, answers map[string]any) any {
	raw := answers[q.Key]
	switch q.Type {
	case "choice_multi":
		return stringListOrValues(raw)
	case "choice_single":
		if s, ok := choiceValueString(raw); ok {
			return s
		}
		return ""
	case "number":
		return float64(toInt64(raw))
	case "bool":
		if b, ok := raw.(bool); ok {
			return b
		}
		return false
	case "file":
		return fileContents(raw)
	default:
		if s, ok := raw.(string); ok {
			return s
		}
		return ""
	}
}

func answerHas(raw any, want string) bool {
	for _, v := range stringListOrValues(raw) {
		if v == want {
			return true
		}
	}
	return false
}

func answerCount(raw any) int {
	switch a := raw.(type) {
	case nil:
		return 0
	case []string:
		return len(a)
	case []any:
		return len(a)
	case string:
		if a == "" {
			return 0
		}
		return 1
	default:
		return 1
	}
}

func calcTruthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case float64:
		return x != 0
	case int64:
		return x != 0
	case int:
		return x != 0
	case string:
		return x != ""
	case []string:
		return len(x) > 0
	case []any:
		return len(x) > 0
	}
	return false
}

func calcToNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case float64:
		return x
	case float32:
		return float64(x)
	case int:
		return float64(x)
	case int64:
		return float64(x)
	case bool:
		if x {
			return 1
		}
		return 0
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return 0
		}
		return f
	case []string:
		return float64(len(x))
	case []any:
		return float64(len(x))
	}
	return 0
}

func calcToString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case int64:
		return strconv.FormatInt(x, 10)
	case int:
		return strconv.Itoa(x)
	}
	return fmt.Sprint(v)
}
