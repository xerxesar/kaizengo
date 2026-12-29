package shell

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type operation struct {
	App          string   `json:"app"`
	Kind         string   `json:"kind"`
	Name         string   `json:"name"`
	Field        string   `json:"field"`
	Operation    string   `json:"operation"`
	Args         []opArg  `json:"args"`
	Returns      string   `json:"returns"`
	ReturnFields []string `json:"returnFields"`
	Dynamic      bool     `json:"dynamic"`
	Description  string   `json:"description"`
	Model        string   `json:"model"`
}

type opArg struct {
	Name        string   `json:"name"`
	Type        string   `json:"type"`
	Required    bool     `json:"required"`
	Description string   `json:"description"`
	Values      []string `json:"values"`
	Default     string   `json:"default"`
	Min         *int     `json:"min,omitempty"`
	Max         *int     `json:"max,omitempty"`
	MinLength   int      `json:"minLength,omitempty"`
	MaxLength   int      `json:"maxLength,omitempty"`
	Pattern     string   `json:"pattern,omitempty"`
	InputFields []opArg  `json:"inputFields"`
}

const catalogQuery = `query($app:String){ platformCatalog(app:$app) {
	app kind name field operation returns returnFields dynamic description model
	args { name type required description values default min max minLength maxLength pattern
		inputFields { name type required description values default }
	}
} }`

func (s *session) catalog(app string) ([]operation, error) {
	var vars map[string]any
	if app != "" {
		vars = map[string]any{"app": app}
	}
	data, err := s.ex.Exec(s.ctx, catalogQuery, vars)
	if err != nil {
		return nil, err
	}
	b, err := json.Marshal(data["platformCatalog"])
	if err != nil {
		return nil, err
	}
	var ops []operation
	if err := json.Unmarshal(b, &ops); err != nil {
		return nil, err
	}
	return ops, nil
}

// resolve finds an operation by app.name, app.field, or bare GraphQL field.
func (s *session) resolve(target string) (operation, error) {
	app, name, dotted := strings.Cut(target, ".")
	if !dotted {
		app, name = "", target
	}
	ops, err := s.catalog(app)
	if err != nil {
		return operation{}, err
	}
	for _, op := range ops {
		if op.Name == name || op.Field == name {
			return op, nil
		}
	}
	if hints := suggestOperations(name, ops); len(hints) > 0 {
		return operation{}, fmt.Errorf("unknown operation %q (try ls %s; did you mean %s?)", target, app, strings.Join(hints, ", "))
	}
	return operation{}, fmt.Errorf("unknown operation %q (try ls %s)", target, app)
}

func suggestOperations(name string, ops []operation) []string {
	query := normalizeOpName(name)
	if query == "" {
		return nil
	}
	type candidate struct {
		score int
		label string
	}
	seen := map[string]bool{}
	var candidates []candidate
	for _, op := range ops {
		label := op.App + "." + op.Name
		if op.App == "" {
			label = op.Name
		}
		if seen[label] {
			continue
		}
		seen[label] = true
		score := nameSimilarity(query, normalizeOpName(op.Name))
		if op.Field != "" {
			if s := nameSimilarity(query, normalizeOpName(op.Field)); s > score {
				score = s
			}
		}
		if op.Model != "" {
			if s := nameSimilarity(query, normalizeOpName(op.Model)); s > score {
				score = s
			}
		}
		if score < 45 {
			continue
		}
		candidates = append(candidates, candidate{score: score, label: label})
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].score != candidates[j].score {
			return candidates[i].score > candidates[j].score
		}
		return candidates[i].label < candidates[j].label
	})
	if len(candidates) > 5 {
		candidates = candidates[:5]
	}
	out := make([]string, 0, len(candidates))
	for _, c := range candidates {
		out = append(out, c.label)
	}
	return out
}

func normalizeOpName(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func nameSimilarity(a, b string) int {
	if a == "" || b == "" {
		return 0
	}
	if a == b {
		return 100
	}
	dist := levenshtein(a, b)
	maxLen := len(a)
	if len(b) > maxLen {
		maxLen = len(b)
	}
	score := 100 * (maxLen - dist) / maxLen
	if strings.Contains(a, b) || strings.Contains(b, a) {
		if score < 55 {
			score = 55
		}
	}
	return score
}

func levenshtein(a, b string) int {
	ar, br := []rune(a), []rune(b)
	prev := make([]int, len(br)+1)
	cur := make([]int, len(br)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ar); i++ {
		cur[0] = i
		for j := 1; j <= len(br); j++ {
			cost := 1
			if ar[i-1] == br[j-1] {
				cost = 0
			}
			del := prev[j] + 1
			ins := cur[j-1] + 1
			sub := prev[j-1] + cost
			if ins < del {
				del = ins
			}
			if sub < del {
				del = sub
			}
			cur[j] = del
		}
		prev, cur = cur, prev
	}
	return prev[len(br)]
}

func argSummary(op operation) string {
	parts := make([]string, 0, len(op.Args))
	for _, a := range op.Args {
		if a.Required {
			parts = append(parts, a.Name+"*")
		} else {
			parts = append(parts, a.Name)
		}
	}
	return strings.Join(parts, " ")
}

type invocation struct {
	values map[string]any
	fields []string
	all    bool
	json   bool
}

func parseInvocation(op operation, tokens []string) (*invocation, error) {
	inv := &invocation{values: map[string]any{}}
	argsByName := map[string]opArg{}
	for _, a := range op.Args {
		argsByName[a.Name] = a
	}
	for i := 0; i < len(tokens); i++ {
		tok := tokens[i]
		switch {
		case tok == "--all":
			inv.all = true
		case tok == "--json":
			inv.json = true
		case tok == "--fields" || strings.HasPrefix(tok, "--fields="):
			var vals []string
			if tok != "--fields" {
				vals = append(vals, splitList(strings.TrimPrefix(tok, "--fields="))...)
			}
			// Accept both `--fields a,b` and space-separated `--fields a b c`.
			for i+1 < len(tokens) {
				next := tokens[i+1]
				if strings.HasPrefix(next, "--") || strings.Contains(next, "=") {
					break
				}
				i++
				vals = append(vals, splitList(next)...)
			}
			if len(vals) == 0 {
				return nil, fmt.Errorf("--fields needs a field or comma-separated list (e.g. --fields code,place)")
			}
			inv.fields = vals
		case strings.HasPrefix(tok, "--"):
			name, raw, hasValue := strings.Cut(strings.TrimPrefix(tok, "--"), "=")
			if _, ok := argsByName[name]; ok {
				example := name + "=<value>"
				if hasValue {
					example = name + "=" + raw
				}
				return nil, fmt.Errorf("unknown flag %s: %s is an operation argument; use %s (flags: --fields, --all, --json)", tok, name, example)
			}
			return nil, fmt.Errorf("unknown flag %s (flags: --fields, --all, --json)", tok)
		default:
			key, raw, ok := strings.Cut(tok, "=")
			if !ok {
				return nil, fmt.Errorf("expected key=value, got %q", tok)
			}
			a, known := argsByName[key]
			if !known {
				return nil, fmt.Errorf("unknown arg %q for %s.%s (args: %s)", key, op.App, op.Name, argSummary(op))
			}
			v, err := coerce(a.Type, raw)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", key, err)
			}
			if err := validateArgValue(a, raw); err != nil {
				return nil, err
			}
			if err := validateArgConstraints(a, raw); err != nil {
				return nil, err
			}
			inv.values[key] = v
		}
	}
	for _, a := range op.Args {
		if _, ok := inv.values[a.Name]; a.Required && !ok {
			return nil, fmt.Errorf("missing required arg %s (%s)%s", a.Name, a.Type, argValuesHint(a))
		}
	}
	if err := validateSelection(op, inv.fields); err != nil {
		return nil, err
	}
	return inv, nil
}

func validateArgValue(a opArg, raw string) error {
	if len(a.Values) == 0 {
		return nil
	}
	got := strings.TrimSpace(raw)
	for _, allowed := range a.Values {
		if got == allowed {
			return nil
		}
	}
	return fmt.Errorf("%s must be one of [%s] (got %q)%s", a.Name, strings.Join(a.Values, " "), got, defaultHint(a))
}

func validateArgConstraints(a opArg, raw string) error {
	if a.Min != nil || a.Max != nil {
		n, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
		if err == nil {
			if a.Min != nil && n < float64(*a.Min) {
				return fmt.Errorf("%s must be >= %d (got %s)", a.Name, *a.Min, strings.TrimSpace(raw))
			}
			if a.Max != nil && n > float64(*a.Max) {
				return fmt.Errorf("%s must be <= %d (got %s)", a.Name, *a.Max, strings.TrimSpace(raw))
			}
		}
	}
	if a.MinLength > 0 || a.MaxLength > 0 || a.Pattern != "" {
		value := strings.TrimSpace(raw)
		length := len([]rune(value))
		if a.MinLength > 0 && length < a.MinLength {
			return fmt.Errorf("%s must be at least %d characters", a.Name, a.MinLength)
		}
		if a.MaxLength > 0 && length > a.MaxLength {
			return fmt.Errorf("%s must be at most %d characters", a.Name, a.MaxLength)
		}
		if a.Pattern != "" {
			re, err := regexp.Compile(a.Pattern)
			if err == nil && !re.MatchString(value) {
				return fmt.Errorf("%s must match pattern %s", a.Name, a.Pattern)
			}
		}
	}
	return nil
}

func argValuesHint(a opArg) string {
	var b strings.Builder
	if len(a.Values) > 0 {
		b.WriteString("; allowed: ")
		b.WriteString(strings.Join(a.Values, ", "))
	}
	if a.Default != "" {
		b.WriteString("; default: ")
		b.WriteString(a.Default)
	}
	return b.String()
}

func defaultHint(a opArg) string {
	if a.Default == "" {
		return ""
	}
	return "; default: " + a.Default
}

func validateSelection(op operation, fields []string) error {
	if len(fields) == 0 {
		return nil
	}
	target := op.App + "." + op.Name
	if len(op.ReturnFields) == 0 {
		return fmt.Errorf("--fields: %s returns %s with no selectable fields", target, op.Returns)
	}
	known := make(map[string]struct{}, len(op.ReturnFields))
	for _, f := range op.ReturnFields {
		known[f] = struct{}{}
	}
	for _, f := range fields {
		if _, ok := known[f]; !ok {
			return fmt.Errorf("unknown field %q for %s (available: %s)", f, target, strings.Join(op.ReturnFields, ", "))
		}
	}
	return nil
}

func (inv *invocation) document(op operation) (string, map[string]any) {
	var decls, call []string
	for _, a := range op.Args {
		if _, ok := inv.values[a.Name]; !ok {
			continue
		}
		decls = append(decls, fmt.Sprintf("$%s: %s", a.Name, a.Type))
		call = append(call, fmt.Sprintf("%s: $%s", a.Name, a.Name))
	}
	head := op.Operation
	if len(decls) > 0 {
		head += "(" + strings.Join(decls, ", ") + ")"
	}
	field := op.Field
	if len(call) > 0 {
		field += "(" + strings.Join(call, ", ") + ")"
	}
	sel := ""
	if fields := inv.selection(op); len(fields) > 0 {
		sel = " { " + strings.Join(fields, " ") + " }"
	}
	return fmt.Sprintf("%s { %s%s }", head, field, sel), inv.values
}

func (inv *invocation) selection(op operation) []string {
	if len(op.ReturnFields) == 0 {
		return nil
	}
	if len(inv.fields) > 0 {
		return inv.fields
	}
	return op.ReturnFields
}

var auditFields = map[string]struct{}{
	"orgId": {}, "authorId": {}, "deleted": {}, "createdAt": {}, "updatedAt": {},
}

func (inv *invocation) columns(op operation) []string {
	sel := inv.selection(op)
	if inv.all || len(inv.fields) > 0 {
		return sel
	}
	out := make([]string, 0, len(sel))
	for _, f := range sel {
		if _, audit := auditFields[f]; !audit {
			out = append(out, f)
		}
	}
	return out
}

// coerce converts a raw CLI value to the GraphQL argument type (e.g. "Int!", "[String!]").
func coerce(gqlType, raw string) (any, error) {
	t := strings.TrimSuffix(gqlType, "!")
	if strings.HasPrefix(t, "[") {
		inner := strings.TrimSuffix(strings.TrimPrefix(t, "["), "]")
		var items []string
		if strings.HasPrefix(strings.TrimSpace(raw), "[") {
			var decoded []any
			if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
				return nil, fmt.Errorf("invalid JSON list: %w", err)
			}
			for _, d := range decoded {
				items = append(items, fmt.Sprint(d))
			}
		} else {
			items = splitList(raw)
		}
		out := make([]any, 0, len(items))
		for _, item := range items {
			v, err := coerce(inner, item)
			if err != nil {
				return nil, err
			}
			out = append(out, v)
		}
		return out, nil
	}
	switch t {
	case "Int":
		n, err := strconv.Atoi(strings.TrimSpace(raw))
		if err != nil {
			return nil, fmt.Errorf("expected Int, got %q", raw)
		}
		return n, nil
	case "Float":
		f, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
		if err != nil {
			return nil, fmt.Errorf("expected Float, got %q", raw)
		}
		return f, nil
	case "Boolean":
		b, err := strconv.ParseBool(strings.TrimSpace(raw))
		if err != nil {
			return nil, fmt.Errorf("expected Boolean, got %q", raw)
		}
		return b, nil
	case "String", "ID":
		return raw, nil
	default:
		// Input objects (e.g. saveListViewPreset input=…) are passed as JSON.
		if strings.HasPrefix(strings.TrimSpace(raw), "{") {
			var obj map[string]any
			if err := json.Unmarshal([]byte(raw), &obj); err != nil {
				return nil, fmt.Errorf("%s: invalid JSON object: %w", t, err)
			}
			return obj, nil
		}
		return raw, nil
	}
}

func splitList(raw string) []string {
	var out []string
	for _, p := range strings.Split(raw, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
