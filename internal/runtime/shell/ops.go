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
	App             string        `json:"app"`
	Kind            string        `json:"kind"`
	Name            string        `json:"name"`
	Field           string        `json:"field"`
	Operation       string        `json:"operation"`
	Args            []opArg       `json:"args"`
	Returns         string        `json:"returns"`
	ReturnFields    []string      `json:"returnFields"`
	Fields          []opField     `json:"fields"`
	LifecycleField  string        `json:"lifecycleField,omitempty"`
	Lifecycle       []opLifecycle `json:"lifecycle,omitempty"`
	GroupableFields []string      `json:"groupableFields,omitempty"`
	Dynamic         bool          `json:"dynamic"`
	Description     string        `json:"description"`
	Model           string        `json:"model"`

	fieldOwners map[string][]fieldOwner
}

type opField struct {
	Name        string    `json:"name"`
	Type        string    `json:"type"`
	Required    bool      `json:"required"`
	Values      []string  `json:"values"`
	Relation    string    `json:"relation,omitempty"`
	Readonly    bool      `json:"readonly,omitempty"`
	Computed    bool      `json:"computed,omitempty"`
	Default     string    `json:"default,omitempty"`
	Description string    `json:"description,omitempty"`
	Fields      []opField `json:"fields,omitempty"`
}

type opLifecycle struct {
	From    []string `json:"from"`
	To      []string `json:"to"`
	Command string   `json:"command,omitempty"`
	System  bool     `json:"system,omitempty"`
}

type fieldOwner struct {
	model     string
	operation string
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
	lifecycleField groupableFields
	lifecycle { from to command system }
	args { name type required description values default min max minLength maxLength pattern
		inputFields { name type required description values default }
	}
	fields { name type required values relation readonly computed default description
		fields { name type required values relation readonly computed default description }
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
			attachFieldOwners(&op, ops)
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
			skippedArg := ""
			for i+1 < len(tokens) {
				next := tokens[i+1]
				if strings.HasPrefix(next, "--") {
					break
				}
				if strings.Contains(next, "=") {
					skippedArg = next
					break
				}
				i++
				vals = append(vals, splitList(next)...)
			}
			if len(vals) == 0 {
				if skippedArg != "" {
					return nil, fmt.Errorf("--fields needs field names before operation arguments (e.g. --fields code,place pageSize=50); %q is an operation argument, not a field", skippedArg)
				}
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
			if name == "dry-run" {
				verb := "query"
				if op.Kind == "command" {
					verb = "run"
				}
				return nil, fmt.Errorf("%s does not support --dry-run; preview with a query or use `batch` for an atomic transaction (supported flags: --fields, --all, --json)", verb)
			}
			return nil, fmt.Errorf("unknown flag %s (flags: --fields, --all, --json)", tok)
		default:
			key, raw, ok := strings.Cut(tok, "=")
			if !ok {
				return nil, fmt.Errorf("expected key=value, got %q", tok)
			}
			a, known := argsByName[key]
			if !known {
				return nil, fmt.Errorf("unknown arg %q for %s.%s (args: %s; run `describe %s.%s` for types and required flags)", key, op.App, op.Name, argSummary(op), op.App, op.Name)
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
	if raw, ok := inv.values["domain"].(string); ok {
		if err := validateDomainExpression(op, raw); err != nil {
			return nil, err
		}
	}
	if hasArg(op, "groupBy") {
		if strings.HasSuffix(op.Name, "Groups") {
			if values, ok := inv.values["groupBy"].([]any); !ok || len(values) == 0 {
				return nil, fmt.Errorf("%s.%s requires groupBy=<field>[,<field2>] (e.g. groupBy=state); run `describe %s.%s` for fields", op.App, op.Name, op.App, op.Name)
			}
		}
		if err := validateGroupableFields(op, inv.values["groupBy"]); err != nil {
			return nil, err
		}
	}
	if hasArg(op, "orderBy") {
		if err := validateGroupableFields(op, inv.values["orderBy"]); err != nil {
			return nil, err
		}
	}
	if err := validateSelection(op, inv.fields); err != nil {
		return nil, err
	}
	return inv, nil
}

func hasArg(op operation, name string) bool {
	for _, a := range op.Args {
		if a.Name == name {
			return true
		}
	}
	return false
}

func validateGroupableFields(op operation, raw any) error {
	if len(op.GroupableFields) == 0 {
		return nil
	}
	allowed := make(map[string]bool, len(op.GroupableFields))
	for _, field := range op.GroupableFields {
		allowed[field] = true
	}
	var items []string
	switch values := raw.(type) {
	case []any:
		for _, item := range values {
			items = append(items, fmt.Sprint(item))
		}
	case []string:
		items = append(items, values...)
	case string:
		items = append(items, splitList(values)...)
	}
	for _, item := range items {
		field, _, _ := strings.Cut(strings.TrimSpace(item), ":")
		field = strings.TrimSpace(field)
		if field == "" || allowed[field] {
			continue
		}
		return fmt.Errorf("%s.%s: unknown groupBy/orderBy field %q (groupable fields: %s)", op.App, op.Name, field, strings.Join(op.GroupableFields, ", "))
	}
	return nil
}

var domainOps = map[string]bool{
	"=": true, "!=": true, ">": true, "<": true, ">=": true, "<=": true,
	"like": true, "ilike": true, "in": true, "not in": true,
	"is set": true, "is not set": true,
}

// validateDomainExpression checks the filter JSON before it reaches the
// executor, returning actionable errors for malformed JSON, unknown fields,
// unknown operators, and invalid enum values instead of silently empty rows.
func validateDomainExpression(op operation, raw string) error {
	text := strings.TrimSpace(raw)
	if text == "" {
		return nil
	}
	var expr any
	if err := json.Unmarshal([]byte(text), &expr); err != nil {
		return fmt.Errorf("domain must be a JSON array like '[[\"field\",\"=\",\"value\"]]' (quote the whole value in the shell): %v", err)
	}
	nodes, ok := expr.([]any)
	if !ok {
		return fmt.Errorf("domain must be a JSON array of [field, op, value] leaves, e.g. '[[\"state\",\"=\",\"draft\"]]'")
	}
	if len(nodes) == 0 {
		return nil
	}
	fields := map[string]opField{}
	for _, f := range op.Fields {
		fields[f.Name] = f
	}
	return validateDomainNode(op, fields, expr)
}

func validateDomainNode(op operation, fields map[string]opField, node any) error {
	items, ok := node.([]any)
	if !ok {
		return fmt.Errorf("domain entries must be arrays: leaves [field, op, value] or groups [\"|\", …]")
	}
	if len(items) == 0 {
		return fmt.Errorf("domain group cannot be empty")
	}
	if first, ok := items[0].(string); ok {
		if first == "|" || first == "&" || first == "!" {
			want := 3
			label := "two operands"
			if first == "!" {
				want = 2
				label = "one operand"
			}
			if len(items) != want {
				return fmt.Errorf("domain prefix %q needs %s (got %d items); nest groups for more operands", first, label, len(items)-1)
			}
			for _, child := range items[1:] {
				if err := validateDomainNode(op, fields, child); err != nil {
					return err
				}
			}
			return nil
		}
		// A string first element is a leaf [field, op, value].
		return validateDomainLeaf(op, fields, items)
	}
	// Otherwise this is a flat list of leaves/groups (implicit AND).
	for _, child := range items {
		if err := validateDomainNode(op, fields, child); err != nil {
			return err
		}
	}
	return nil
}

func validateDomainLeaf(op operation, fields map[string]opField, items []any) error {
	if len(items) < 2 {
		return fmt.Errorf("domain leaf must be [field, op, value] (got %d item)", len(items))
	}
	fieldName, ok := items[0].(string)
	if !ok || strings.TrimSpace(fieldName) == "" {
		return fmt.Errorf("domain leaf field must be a non-empty string")
	}
	operator, ok := items[1].(string)
	if !ok || !domainOps[strings.ToLower(strings.TrimSpace(operator))] {
		return fmt.Errorf("unknown domain operator %v (allowed: = != > < >= <= like ilike in \"not in\" \"is set\" \"is not set\")", items[1])
	}
	operator = strings.ToLower(strings.TrimSpace(operator))
	if len(items) < 3 && operator != "is set" && operator != "is not set" {
		return fmt.Errorf("domain leaf [%q,%q] needs a value: [field, op, value]", fieldName, operator)
	}
	if len(items) > 3 {
		return fmt.Errorf("domain leaf must be [field, op, value] (got %d items)", len(items))
	}

	directField := strings.TrimSpace(fieldName)
	head := directField
	if dot := strings.IndexByte(head, '.'); dot >= 0 {
		head = head[:dot]
	}
	target, known := fields[head]
	if len(fields) > 0 && !known {
		if strings.Contains(fieldName, ".") && head == "" {
			return fmt.Errorf("domain field path %q is invalid", fieldName)
		}
		available := make([]string, 0, len(op.Fields))
		for _, f := range op.Fields {
			available = append(available, f.Name)
		}
		suggestion := ""
		if closest := closestReturnField(head, available); closest != "" {
			suggestion = fmt.Sprintf("; did you mean %q?", closest)
		}
		return fmt.Errorf("unknown domain field %q for %s.%s%s (run `describe %s.%s` for fields)", fieldName, op.App, op.Name, suggestion, op.App, op.Name)
	}
	if known && !strings.Contains(fieldName, ".") && len(target.Values) > 0 && len(items) >= 3 {
		switch operator {
		case "=", "!=", "in", "not in":
			var values []any
			if operator == "in" || operator == "not in" {
				list, ok := items[2].([]any)
				if !ok {
					return fmt.Errorf("domain operator %q expects a JSON array of values (got %T)", operator, items[2])
				}
				values = list
			} else {
				values = []any{items[2]}
			}
			allowed := map[string]bool{}
			for _, v := range target.Values {
				allowed[v] = true
			}
			for _, value := range values {
				got := fmt.Sprint(value)
				if !allowed[got] {
					return fmt.Errorf("invalid value %q for domain field %q; allowed: %s", got, fieldName, strings.Join(target.Values, ", "))
				}
			}
		}
	}
	return nil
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
		if strings.Contains(f, "=") {
			return fmt.Errorf("--fields contains %q: operation arguments like %s belong outside --fields (e.g. --fields id,name pageSize=50)", f, f)
		}
		if _, ok := known[f]; !ok {
			return unknownFieldError(op, f)
		}
	}
	return nil
}

func unknownFieldError(op operation, field string) error {
	target := op.App + "." + op.Name
	available := op.ReturnFields
	if len(available) > 12 {
		available = available[:12]
	}
	message := fmt.Sprintf("unknown field %q for %s (available: %s", field, target, strings.Join(available, ", "))
	if len(op.ReturnFields) > len(available) {
		message += fmt.Sprintf(", +%d more", len(op.ReturnFields)-len(available))
	}
	message += ")"
	hint := fmt.Sprintf("; run `describe %s` for the full schema", target)
	if owners := op.fieldOwners[field]; len(owners) > 0 {
		parts := make([]string, 0, len(owners))
		for _, owner := range owners {
			label := owner.model
			if owner.operation != "" {
				label += " (" + owner.operation + ")"
			}
			parts = append(parts, label)
		}
		return fmt.Errorf("%s; %q belongs to model %s — use that model's fields and operation%s", message, field, strings.Join(parts, ", "), hint)
	}
	if closest := closestReturnField(field, op.ReturnFields); closest != "" {
		return fmt.Errorf("%s; did you mean %q?%s", message, closest, hint)
	}
	return fmt.Errorf("%s%s", message, hint)
}

func closestReturnField(field string, available []string) string {
	best := ""
	bestScore := 64
	for _, candidate := range available {
		if score := nameSimilarity(strings.ToLower(field), strings.ToLower(candidate)); score > bestScore {
			best = candidate
			bestScore = score
		}
	}
	return best
}

// attachFieldOwners records which sibling models in the same app own each
// return field. Unknown --fields errors can then point at the model that owns
// the field instead of only listing the current model's fields.
func attachFieldOwners(op *operation, ops []operation) {
	if op.Model == "" {
		return
	}
	byField := map[string]map[string]fieldOwner{}
	for _, sibling := range ops {
		if sibling.App != op.App || sibling.Model == "" || sibling.Model == op.Model {
			continue
		}
		label := sibling.App + "." + sibling.Model
		for _, field := range sibling.ReturnFields {
			owners := byField[field]
			if owners == nil {
				owners = map[string]fieldOwner{}
				byField[field] = owners
			}
			owner, ok := owners[label]
			if !ok {
				owner = fieldOwner{model: label}
			}
			if owner.operation == "" && sibling.Kind == "query" {
				owner.operation = "query " + sibling.App + "." + sibling.Name
			}
			owners[label] = owner
		}
	}
	if len(byField) == 0 {
		return
	}
	op.fieldOwners = make(map[string][]fieldOwner, len(byField))
	for field, owners := range byField {
		list := make([]fieldOwner, 0, len(owners))
		for _, owner := range owners {
			list = append(list, owner)
		}
		sort.Slice(list, func(i, j int) bool { return list[i].model < list[j].model })
		op.fieldOwners[field] = list
	}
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
	if inv.all {
		return op.ReturnFields
	}
	// Request only business fields by default; --all opts into audit columns
	// and relation ID-array columns (e.g. sampleIds).
	out := make([]string, 0, len(op.ReturnFields))
	for _, f := range op.ReturnFields {
		if !isAuditField(f) && !strings.HasSuffix(f, "Ids") {
			out = append(out, f)
		}
	}
	if len(out) == 0 {
		return op.ReturnFields
	}
	return out
}

var auditFields = map[string]struct{}{
	"orgId": {}, "authorId": {}, "deleted": {}, "createdAt": {}, "updatedAt": {},
}

func (inv *invocation) columns(op operation) []string {
	return inv.selection(op)
}

const defaultQueryPageSize = 50

// defaultLimit applies a bounded page size to list queries that support
// pagination so an unbounded default read cannot flood the CLI/agent context.
func (inv *invocation) defaultLimit(op operation) int {
	if op.Kind != "query" || !hasArg(op, "pageSize") {
		return 0
	}
	if _, ok := inv.values["pageSize"]; ok {
		return 0
	}
	inv.values["pageSize"] = defaultQueryPageSize
	return defaultQueryPageSize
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
