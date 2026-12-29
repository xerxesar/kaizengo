// Package shell implements the KaizenGo CLI grammar. Every command compiles to
// GraphQL operations run through an Executor, so the web terminal, command
// palette, and native kaizen client share one implementation and the same ACL.
package shell

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// Executor runs a GraphQL document as the calling user.
type Executor interface {
	Exec(ctx context.Context, query string, vars map[string]any) (map[string]any, error)
}

// Result is the outcome of one command line.
type Result struct {
	OK     bool
	Output string
	Data   any
}

type command struct {
	usage   string
	summary string
	// mutating marks commands that can change platform state and therefore
	// require explicit approval. readOnlySubcommands lists subcommands that
	// are safe even for an otherwise mutating command.
	mutating            bool
	readOnlySubcommands []string
	run                 func(s *session, args []string) (string, any, error)
}

type session struct {
	ctx context.Context
	ex  Executor
}

var commands map[string]command

func init() {
	commands = map[string]command{
		"help":     {usage: "help [command]", summary: "Grouped command list or one command's usage", run: cmdHelp},
		"man":      {usage: "man <command> [domain-sub]", summary: "Detailed manual for a command", run: cmdMan},
		"whoami":   {usage: "whoami", summary: "Current user, org, and roles", run: cmdWhoami},
		"apps":     {usage: "apps", summary: "Apps with callable operations", run: cmdApps},
		"app":      {usage: "app [list|install <name>|upgrade <name>]", summary: "App management (list/install/upgrade apps)", mutating: true, readOnlySubcommands: []string{"list"}, run: cmdApp},
		"ls":       {usage: "ls [app]", summary: "List queries and commands", run: cmdLs},
		"describe": {usage: "describe <app.op>", summary: "Arguments and return fields of an operation", run: cmdDescribe},
		"query":    {usage: "query <app.op> [key=value …] [--fields a,b] [--all] [--json]", summary: "Run a query", run: cmdInvoke("query", "query")},
		"export":   {usage: "export <app.list> [key=value …] [--fields a,b] [--all] [--format csv|json]", summary: "Export query rows as CSV or JSON", run: cmdExport},
		"run":      {usage: "run <app.op> [key=value …] [--fields a,b] [--all] [--json]", summary: "Run a command", mutating: true, run: cmdInvoke("command", "run")},
		"batch":    {usage: batchUsage, summary: "Run command mutations atomically in one transaction with $ref links", mutating: true, run: cmdBatch},
		"open":     {usage: "open <app> [page] | open <app>.<model> [id=<id>] [--new] [--form=<view>] [--new-tab]", summary: "Open a page, list, or form in the SPA", run: cmdOpen},
		"domain":   {usage: domainUsage, summary: "Show, apply, revert, back up, and restore app domains", mutating: true, readOnlySubcommands: domainReadOnlySubcommands, run: cmdDomain},
		"plugins":  {usage: "plugins", summary: "External Go apps loaded over gRPC", run: cmdPlugins},
		"gql":      {usage: "gql <document> [variables-json]", summary: "Run raw GraphQL", mutating: true, run: cmdGQL},
		"workflow": {usage: "workflow runs | show <id> | notifications | approve <runId> <approved|rejected> | dismiss <runId>", summary: "List runs, show steps, ack an approval, or dismiss a run", mutating: true, readOnlySubcommands: []string{"runs", "show", "notifications"}, run: cmdWorkflow},
		"job":      {usage: "job runs | show <id> | run <app.name>", summary: "List job runs or run a job now", mutating: true, readOnlySubcommands: []string{"runs", "show"}, run: cmdJob},
	}
}

var domainReadOnlySubcommands = []string{
	"list", "ls", "show", "get",
	"show-view", "show-menu", "show-query", "show-command", "show-model", "show-policy",
	"history", "log", "conflicts", "diff", "export", "backup",
}

// CheckLine validates a command line before execution. Unknown commands return
// an actionable error with the closest registered command and tool-routing hint.
func CheckLine(line string) error {
	tokens, err := split(strings.TrimSpace(line))
	if err != nil {
		return err
	}
	if len(tokens) == 0 {
		return nil
	}
	name := strings.ToLower(tokens[0])
	if _, ok := commands[name]; ok {
		return nil
	}
	if suggestion := SuggestCommand(name); suggestion != "" {
		return fmt.Errorf("unknown command %q; did you mean %q? Only commands listed in the runtime CLI reference exist; for docs/skills use the knowledge_search tool", name, suggestion)
	}
	return fmt.Errorf("unknown command %q; only commands listed in the runtime CLI reference exist (for docs/skills use the knowledge_search tool, for record text search use platform_search)", name)
}

// SuggestCommand returns the closest registered command within edit distance 2.
func SuggestCommand(name string) string {
	name = strings.ToLower(strings.TrimSpace(name))
	if name == "" {
		return ""
	}
	best := ""
	bestDist := 3
	names := make([]string, 0, len(commands))
	for candidate := range commands {
		names = append(names, candidate)
	}
	sort.Strings(names)
	for _, candidate := range names {
		dist := editDistance(name, candidate)
		if dist < bestDist {
			best = candidate
			bestDist = dist
		}
	}
	return best
}

func editDistance(a, b string) int {
	ar := []rune(a)
	br := []rune(b)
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
			cur[j] = minInt(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev, cur = cur, prev
	}
	return prev[len(br)]
}

func minInt(values ...int) int {
	best := values[0]
	for _, value := range values[1:] {
		if value < best {
			best = value
		}
	}
	return best
}

// LineNeedsApproval reports whether a shell command line can change platform
// state and therefore requires explicit user approval. Classification comes
// from command metadata; gql is classified by its document. Unknown or
// unparsable lines fail closed.
func LineNeedsApproval(line string) bool {
	tokens, err := split(strings.TrimSpace(line))
	if err != nil {
		return true
	}
	if len(tokens) == 0 {
		return false
	}

	name := strings.ToLower(tokens[0])
	cmd, ok := commands[name]
	if !ok {
		return true
	}
	if !cmd.mutating {
		return false
	}
	if name == "gql" {
		return gqlNeedsApproval(tokens)
	}
	if len(cmd.readOnlySubcommands) == 0 {
		return true
	}
	if len(tokens) < 2 {
		return false
	}

	sub := strings.ToLower(tokens[1])
	for _, readOnly := range cmd.readOnlySubcommands {
		if sub == readOnly {
			return false
		}
	}
	return true
}

func gqlNeedsApproval(tokens []string) bool {
	if len(tokens) < 2 {
		return false
	}
	document := strings.ToLower(strings.TrimSpace(tokens[1]))
	return !(strings.HasPrefix(document, "{") || strings.HasPrefix(document, "query"))
}

// Commands returns command names with usage, for client-side completion and help.
func Commands() []CommandInfo {
	out := make([]CommandInfo, 0, len(commands))
	for name, c := range commands {
		out = append(out, CommandInfo{Name: name, Usage: c.usage, Summary: c.summary})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// CommandInfo describes one shell command.
type CommandInfo struct {
	Name    string
	Usage   string
	Summary string
}

// Run parses and executes one command line (optionally with a heredoc).
func Run(ctx context.Context, ex Executor, input string) Result {
	tokens, err := split(strings.TrimSpace(input))
	if err != nil {
		return fail(err)
	}
	if len(tokens) == 0 {
		return Result{OK: true}
	}
	c, ok := commands[tokens[0]]
	if !ok {
		return fail(fmt.Errorf("unknown command %q (try help)", tokens[0]))
	}
	out, data, err := c.run(&session{ctx: ctx, ex: ex}, tokens[1:])
	if err != nil {
		if out != "" || data != nil {
			// Keep structured payload (e.g. migrateRequired + proposedSpec) for the SPA.
			if out == "" {
				out = "error: " + err.Error()
			}
			return Result{OK: false, Output: out, Data: data}
		}
		return fail(err)
	}
	return Result{OK: true, Output: out, Data: data}
}

func fail(err error) Result {
	return Result{OK: false, Output: "error: " + err.Error()}
}

func argDetails(a opArg) string {
	var details []string
	if a.Required {
		details = append(details, "required")
	}
	if a.Default != "" {
		details = append(details, "default: "+a.Default)
	}
	if len(a.Values) > 0 {
		details = append(details, "one of: "+strings.Join(a.Values, ", "))
	}
	if a.Min != nil && a.Max != nil {
		details = append(details, fmt.Sprintf("range: %d..%d", *a.Min, *a.Max))
	} else if a.Min != nil {
		details = append(details, fmt.Sprintf("min: %d", *a.Min))
	} else if a.Max != nil {
		details = append(details, fmt.Sprintf("max: %d", *a.Max))
	}
	if a.MinLength > 0 || a.MaxLength > 0 {
		details = append(details, fmt.Sprintf("length: %d..%d", a.MinLength, a.MaxLength))
	}
	if a.Pattern != "" {
		details = append(details, "pattern: "+a.Pattern)
	}
	if a.Description != "" {
		details = append(details, a.Description)
	}
	return strings.Join(details, "; ")
}

func cmdWhoami(s *session, _ []string) (string, any, error) {
	data, err := s.ex.Exec(s.ctx, `{ me { email name orgId roles } }`, nil)
	if err != nil {
		return "", nil, err
	}
	return formatValue(data["me"], nil), data["me"], nil
}

func cmdApps(s *session, _ []string) (string, any, error) {
	ops, err := s.catalog("")
	if err != nil {
		return "", nil, err
	}
	type counts struct {
		queries, commands int
		dynamic           bool
	}
	byApp := map[string]*counts{}
	var names []string
	for _, op := range ops {
		c, ok := byApp[op.App]
		if !ok {
			c = &counts{}
			byApp[op.App] = c
			names = append(names, op.App)
		}
		if op.Kind == "query" {
			c.queries++
		} else {
			c.commands++
		}
		c.dynamic = c.dynamic || op.Dynamic
	}
	rows := [][]string{}
	for _, n := range names {
		c := byApp[n]
		src := "compiled"
		switch {
		case c.dynamic:
			src = "dynamic"
		case n == "graphql":
			src = "root fields"
		}
		rows = append(rows, []string{n, strconv.Itoa(c.queries), strconv.Itoa(c.commands), src})
	}
	return table([]string{"app", "queries", "commands", "source"}, rows), names, nil
}

func cmdLs(s *session, args []string) (string, any, error) {
	app := ""
	if len(args) > 0 {
		app = args[0]
	}
	ops, err := s.catalog(app)
	if err != nil {
		return "", nil, err
	}
	rows := [][]string{}
	for _, op := range ops {
		rows = append(rows, []string{op.App + "." + op.Name, op.Kind, argSummary(op)})
	}
	if len(rows) == 0 {
		return "no operations", ops, nil
	}
	return table([]string{"operation", "kind", "args"}, rows), ops, nil
}

func cmdDescribe(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: describe <app.op>")
	}
	op, err := s.resolve(args[0])
	if err != nil {
		return "", nil, err
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s.%s  (%s, GraphQL %s %s)\n", op.App, op.Name, op.Kind, op.Operation, op.Field)
	if op.Description != "" {
		fmt.Fprintf(&b, "%s\n", op.Description)
	}
	rows := [][]string{}
	for _, a := range op.Args {
		rows = append(rows, []string{a.Name, a.Type, argDetails(a)})
		for _, in := range a.InputFields {
			rows = append(rows, []string{a.Name + "." + in.Name, in.Type, argDetails(in)})
		}
	}
	if len(rows) > 0 {
		b.WriteString(table([]string{"arg", "type", "details"}, rows))
		b.WriteString("\n")
	}
	fmt.Fprintf(&b, "returns %s", op.Returns)
	if len(op.ReturnFields) > 0 {
		fmt.Fprintf(&b, " { %s }", strings.Join(op.ReturnFields, " "))
	}
	return b.String(), op, nil
}

func cmdInvoke(kind, name string) func(*session, []string) (string, any, error) {
	return func(s *session, args []string) (string, any, error) {
		if len(args) == 0 {
			return "", nil, fmt.Errorf("usage: %s", commands[name].usage)
		}
		op, err := s.resolve(args[0])
		if err != nil {
			return "", nil, err
		}
		if op.Kind != kind {
			alt := "run"
			if op.Kind == "query" {
				alt = "query"
			}
			return "", nil, fmt.Errorf("%s.%s is a %s; use %s", op.App, op.Name, op.Kind, alt)
		}
		inv, err := parseInvocation(op, args[1:])
		if err != nil {
			return "", nil, err
		}
		doc, vars := inv.document(op)
		data, err := s.ex.Exec(s.ctx, doc, vars)
		if err != nil {
			return "", nil, err
		}
		value := data[op.Field]
		if inv.json {
			return prettyJSON(value), value, nil
		}
		return formatValue(value, inv.columns(op)), value, nil
	}
}

func cmdPlugins(s *session, _ []string) (string, any, error) {
	data, err := s.ex.Exec(s.ctx, `{ platformPlugins { name version path apps hooks handlers error } }`, nil)
	if err != nil {
		return "", nil, err
	}
	list, _ := data["platformPlugins"].([]any)
	if len(list) == 0 {
		return "no plugins loaded (set KaizenGo_PLUGINS)", list, nil
	}
	return formatValue(list, []string{"name", "version", "apps", "hooks", "handlers", "error"}), list, nil
}

func cmdGQL(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: gql <document> [variables-json]")
	}
	var vars map[string]any
	if len(args) > 1 {
		if err := json.Unmarshal([]byte(args[1]), &vars); err != nil {
			return "", nil, fmt.Errorf("variables: %w", err)
		}
	}
	data, err := s.ex.Exec(s.ctx, args[0], vars)
	if err != nil {
		return "", nil, err
	}
	return prettyJSON(data), data, nil
}

func changeList(title string, raw any) string {
	var b strings.Builder
	b.WriteString(title)
	list, _ := raw.([]any)
	for _, c := range list {
		fmt.Fprintf(&b, "\n  • %v", c)
	}
	return b.String()
}
