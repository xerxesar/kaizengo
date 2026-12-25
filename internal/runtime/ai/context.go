package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/extension"
	"kaizengo/internal/runtime/shell"
)

const (
	maxRuntimeContextChars       = 18000
	maxCommandsSectionChars      = 2000
	maxAppsSectionChars          = 6000
	maxModelFieldsSectionChars   = 2400
	maxCurrentAppSectionChars    = 6000
	maxMenusSectionChars         = 1000
	maxAppSummaryChars           = 220
	maxOperationDescriptionChars = 160
	maxOperationLineChars        = 900
	maxMenuItems                 = 60
	maxReturnFieldNames          = 24
	maxEnumValues                = 12
	inlineEllipsis               = "…"
)

type contextApp struct {
	name    string
	title   string
	summary string
	route   string
	spec    appspec.AppSpec
	hasSpec bool
}

type runtimeContextData struct {
	commands []shell.CommandInfo
	ops      []engine.Operation
	apps     map[string]contextApp
	menus    []views.Menu
}

// buildRuntimeContext generates compact, ACL-filtered workspace metadata for
// the assistant system prompt: CLI commands, accessible apps and operations,
// current app/model catalog/menus. It runs once per chat request so the model
// does not need discovery tool calls for information already on screen.
func buildRuntimeContext(ctx context.Context, host *module.Host, pc *pageContext) string {
	currentApp := ""
	if pc != nil {
		currentApp = strings.TrimSpace(pc.App)
	}
	data := collectRuntimeContext(ctx, host, currentApp)
	return formatRuntimeContext(data, currentApp, resolveCurrentModel(data, currentApp, pc))
}

// resolveCurrentModel fills the model for custom view pages (e.g. BoreholeList
// whose menu names only a view) from the live app spec, so the assistant gets
// the model field schema without needing a lookup tool call.
func resolveCurrentModel(data runtimeContextData, currentApp string, pc *pageContext) string {
	if pc == nil {
		return ""
	}
	if model := strings.TrimSpace(pc.Model); model != "" {
		return model
	}
	viewName := strings.TrimSpace(pc.View)
	if viewName == "" {
		return ""
	}
	info, ok := data.apps[currentApp]
	if !ok || !info.hasSpec {
		return ""
	}
	for _, view := range info.spec.Views {
		if !strings.EqualFold(view.Name, viewName) {
			continue
		}
		if model := strings.TrimSpace(view.Model); model != "" {
			return model
		}
		for _, component := range view.Components {
			if model := strings.TrimSpace(component.Model); model != "" {
				return model
			}
		}
	}
	return ""
}

func collectRuntimeContext(ctx context.Context, host *module.Host, currentApp string) runtimeContextData {
	data := runtimeContextData{
		commands: shell.Commands(),
		apps:     map[string]contextApp{},
	}
	if host == nil {
		return data
	}

	ops, err := engine.Catalog(ctx, host, "")
	if err != nil {
		ops = nil
	}
	data.ops = ops

	navEntries, err := engine.FilterShellNav(ctx, host, host.NavEntries())
	if err != nil {
		navEntries = nil
	}
	navByID := make(map[string]module.NavEntry, len(navEntries))
	for _, entry := range navEntries {
		navByID[entry.ID] = entry
	}

	for _, op := range ops {
		if _, ok := data.apps[op.App]; ok {
			continue
		}
		data.apps[op.App] = appContextFor(host, op.App, navByID[op.App])
	}
	for _, entry := range navEntries {
		if _, ok := data.apps[entry.ID]; ok {
			continue
		}
		data.apps[entry.ID] = appContextFor(host, entry.ID, entry)
	}

	if currentApp == "" {
		return data
	}
	info, ok := data.apps[currentApp]
	if !ok || !info.hasSpec {
		return data
	}
	menus := extension.BuildMenuCatalog(info.name, info.spec.Menus)
	filtered, err := engine.FilterMenuCatalog(ctx, host, info.name, menus)
	if err != nil {
		return data
	}
	data.menus = filtered
	return data
}

func appContextFor(host *module.Host, name string, nav module.NavEntry) contextApp {
	info := contextApp{name: name, title: name}
	if strings.TrimSpace(nav.Title) != "" {
		info.title = strings.TrimSpace(nav.Title)
	}
	if route := strings.TrimSpace(nav.Route); route != "" {
		info.route = "/app/" + strings.Trim(route, "/")
	}

	if app, ok := engine.AppFromHost(host, name); ok {
		spec := app.Spec()
		info.spec = spec
		info.hasSpec = spec.Name != ""
		if strings.TrimSpace(spec.Title) != "" {
			info.title = strings.TrimSpace(spec.Title)
		}
		if strings.TrimSpace(spec.Summary) != "" {
			info.summary = strings.TrimSpace(spec.Summary)
		}
		if info.route == "" {
			route := strings.TrimSpace(spec.Nav.Route)
			if route == "" {
				route = spec.Name
			}
			if route != "" {
				info.route = "/app/" + strings.Trim(route, "/")
			}
		}
	}

	if info.summary == "" {
		for _, mf := range host.Loaded {
			if mf.Name == name {
				info.summary = strings.TrimSpace(mf.Summary)
				break
			}
		}
	}
	if name == engine.GraphQLApp {
		info.title = "Platform GraphQL API"
		if info.summary == "" {
			info.summary = "Platform root fields (settings, presets, actions)"
		}
	}
	if strings.TrimSpace(info.title) == "" {
		info.title = name
	}
	return info
}

func formatRuntimeContext(data runtimeContextData, currentApp, currentModel string) string {
	var sections []string
	add := func(section string) {
		if strings.TrimSpace(section) != "" {
			sections = append(sections, section)
		}
	}

	opsByApp := map[string][]engine.Operation{}
	for _, op := range data.ops {
		opsByApp[op.App] = append(opsByApp[op.App], op)
	}

	add(formatCommandsSection(data.commands))
	add(formatAppsSection(data, opsByApp, currentApp))
	add(formatCurrentAppSection(data, opsByApp[currentApp], currentApp, currentModel))
	add(formatModelFieldsSection(data, currentApp, currentModel))
	add(formatMenusSection(data.menus, currentApp))

	return truncateText(strings.Join(sections, "\n\n"), maxRuntimeContextChars)
}

func formatCommandsSection(commands []shell.CommandInfo) string {
	if len(commands) == 0 {
		return ""
	}
	section := newContextSection(maxCommandsSectionChars)
	section.add("Runtime CLI commands (each platform_shell `commands` entry is one complete line; never chain commands with ;, &&, ||, or |):")
	for _, command := range commands {
		line := "- " + command.Usage
		if command.Summary != "" {
			line += " — " + command.Summary
		}
		if !section.add(line) {
			break
		}
	}
	return section.String()
}

func formatAppsSection(data runtimeContextData, opsByApp map[string][]engine.Operation, currentApp string) string {
	names := make([]string, 0, len(data.apps))
	for name := range data.apps {
		names = append(names, name)
	}
	sort.Slice(names, func(i, j int) bool {
		if (names[i] == currentApp) != (names[j] == currentApp) {
			return names[i] == currentApp
		}
		return names[i] < names[j]
	})

	section := newContextSection(maxAppsSectionChars)
	section.add("Apps you can access (exact operation names; use `describe <app.op>` only for details missing from current app context):")
	for _, name := range names {
		info := data.apps[name]
		line := "- " + name
		if info.title != "" && info.title != name {
			line += " (" + info.title + ")"
		}
		if info.route != "" {
			line += " at " + info.route
		}
		if summary := clipText(info.summary, maxAppSummaryChars); summary != "" {
			line += " — " + summary
		}
		queries, commands := operationNames(opsByApp[name])
		if len(queries) > 0 {
			line += "; queries: " + strings.Join(queries, ", ")
		}
		if len(commands) > 0 {
			line += "; commands: " + strings.Join(commands, ", ")
		}
		if !section.add(line) {
			break
		}
	}
	return section.String()
}

func operationNames(ops []engine.Operation) (queries, commands []string) {
	for _, op := range ops {
		if op.Kind == engine.KindQuery {
			queries = append(queries, op.Name)
			continue
		}
		commands = append(commands, op.Name)
	}
	return queries, commands
}

func formatCurrentAppSection(data runtimeContextData, ops []engine.Operation, currentApp, currentModel string) string {
	if currentApp == "" || len(ops) == 0 {
		return ""
	}
	info := data.apps[currentApp]
	ordered := prioritizeModelOps(ops, currentModel)

	section := newContextSection(maxCurrentAppSectionChars)
	header := fmt.Sprintf("Current app `%s`", currentApp)
	if info.title != "" && info.title != currentApp {
		header += " (" + info.title + ")"
	}
	section.add(header + " authorized operations (use `query` for read, `run` for write; args are key=value, GraphQL `!` means required):")
	for _, op := range ordered {
		line := clipText(formatOperationLine(op), maxOperationLineChars)
		if !section.add(line) {
			section.add(fmt.Sprintf("(more operations omitted; run `ls %s` or `describe <app.op>`)", currentApp))
			break
		}
	}
	return section.String()
}

func prioritizeModelOps(ops []engine.Operation, model string) []engine.Operation {
	model = strings.TrimSpace(model)
	if model == "" {
		return ops
	}
	out := make([]engine.Operation, len(ops))
	copy(out, ops)
	sort.SliceStable(out, func(i, j int) bool {
		return strings.EqualFold(out[i].Model, model) && !strings.EqualFold(out[j].Model, model)
	})
	return out
}

func formatOperationLine(op engine.Operation) string {
	verb := "query"
	if op.Kind != engine.KindQuery {
		verb = "run"
	}

	var b strings.Builder
	b.WriteString("- ")
	b.WriteString(verb)
	b.WriteString(" ")
	b.WriteString(op.App)
	b.WriteString(".")
	b.WriteString(op.Name)
	if len(op.Args) > 0 {
		args := make([]string, 0, len(op.Args))
		for _, arg := range op.Args {
			args = append(args, formatOperationArg(arg))
		}
		b.WriteString(" args: ")
		b.WriteString(strings.Join(args, ", "))
	}
	if returns := strings.TrimSpace(op.Returns); returns != "" {
		b.WriteString(" -> ")
		b.WriteString(returns)
	}
	if len(op.ReturnFields) > 0 {
		fields := limitStringValues(op.ReturnFields, maxReturnFieldNames)
		b.WriteString(" fields: {")
		b.WriteString(strings.Join(fields, ", "))
		b.WriteString("}")
	}
	if desc := clipText(op.Description, maxOperationDescriptionChars); desc != "" {
		b.WriteString(" — ")
		b.WriteString(desc)
	}
	return b.String()
}

func formatOperationArg(arg engine.OperationArg) string {
	var b strings.Builder
	b.WriteString(arg.Name)
	if argType := strings.TrimSpace(arg.Type); argType != "" {
		b.WriteString(":")
		b.WriteString(argType)
	}
	if len(arg.Values) > 0 {
		b.WriteString(" [")
		b.WriteString(strings.Join(limitStringValues(arg.Values, maxEnumValues), "|"))
		b.WriteString("]")
	}
	if arg.Default != "" {
		b.WriteString("=")
		b.WriteString(arg.Default)
	}
	if len(arg.InputFields) > 0 {
		fields := make([]string, 0, len(arg.InputFields))
		for _, field := range arg.InputFields {
			fields = append(fields, formatInputField(field))
		}
		b.WriteString(" {")
		b.WriteString(strings.Join(fields, ", "))
		b.WriteString("}")
	}
	return b.String()
}

func formatInputField(field engine.OperationInputField) string {
	var b strings.Builder
	b.WriteString(field.Name)
	if fieldType := strings.TrimSpace(field.Type); fieldType != "" {
		b.WriteString(":")
		b.WriteString(fieldType)
	}
	if len(field.Values) > 0 {
		b.WriteString("[")
		b.WriteString(strings.Join(limitStringValues(field.Values, maxEnumValues), "|"))
		b.WriteString("]")
	}
	if field.Default != "" {
		b.WriteString("=")
		b.WriteString(field.Default)
	}
	return b.String()
}

func formatModelFieldsSection(data runtimeContextData, currentApp, currentModel string) string {
	if currentApp == "" || currentModel == "" {
		return ""
	}
	info, ok := data.apps[currentApp]
	if !ok || !info.hasSpec {
		return ""
	}
	model, ok := findModelSpec(info.spec, currentModel)
	if !ok {
		return ""
	}
	if !modelInCatalog(data.ops, currentApp, model.Name) {
		return ""
	}

	section := newContextSection(maxModelFieldsSectionChars)
	section.add(fmt.Sprintf("Current model `%s.%s` fields (use these exact field names in args, domains, groupBy, orderBy, and --fields):", currentApp, model.Name))
	section.add("- id: ID (primary key)")
	for _, field := range model.Fields {
		if field.Name == "id" {
			continue
		}
		if !section.add(formatModelField(field)) {
			break
		}
	}
	return section.String()
}

func modelInCatalog(ops []engine.Operation, app, model string) bool {
	for _, op := range ops {
		if op.App == app && strings.EqualFold(op.Model, model) {
			return true
		}
	}
	return false
}

func findModelSpec(spec appspec.AppSpec, name string) (appspec.ModelSpec, bool) {
	for _, model := range spec.Models {
		if strings.EqualFold(model.Name, name) {
			return model, true
		}
	}
	return appspec.ModelSpec{}, false
}

func formatModelField(field appspec.FieldSpec) string {
	typ := strings.TrimSpace(field.Type)
	if typ == "" {
		typ = "string"
	}
	if field.Required {
		typ += "!"
	}
	var attrs []string
	if len(field.Values) > 0 {
		attrs = append(attrs, "values: "+strings.Join(limitStringValues(field.Values, maxEnumValues), "|"))
	}
	if relation := strings.TrimSpace(field.Relation); relation != "" {
		attrs = append(attrs, "relation: "+relation)
	}
	if field.Default != nil {
		if value := scalarText(field.Default); value != "" {
			attrs = append(attrs, "default="+value)
		}
	}
	if field.Readonly {
		attrs = append(attrs, "readonly")
	}
	if field.Unique {
		attrs = append(attrs, "unique")
	}
	if field.Indexed {
		attrs = append(attrs, "indexed")
	}
	if field.Compute != "" || field.Related != "" {
		attrs = append(attrs, "computed")
	}
	line := "- " + field.Name + ": " + typ
	if len(attrs) > 0 {
		line += " (" + strings.Join(attrs, ", ") + ")"
	}
	return line
}

func scalarText(value any) string {
	switch typed := value.(type) {
	case nil:
		return ""
	case string:
		return typed
	}
	if b, err := json.Marshal(value); err == nil {
		return string(b)
	}
	return fmt.Sprint(value)
}

func formatMenusSection(menus []views.Menu, currentApp string) string {
	if currentApp == "" || len(menus) == 0 {
		return ""
	}
	section := newContextSection(maxMenusSectionChars)
	section.add(fmt.Sprintf("Current app `%s` navigation (use `open %s <page>`; values are live menu pages/views):", currentApp, currentApp))
	added := 0
	for _, item := range leafMenus(menus) {
		if added >= maxMenuItems {
			break
		}
		line := formatMenuLine(item)
		if line == "" {
			continue
		}
		if !section.add(line) {
			break
		}
		added++
	}
	return section.String()
}

func leafMenus(items []views.Menu) []views.Menu {
	out := make([]views.Menu, 0, len(items))
	for _, item := range items {
		if len(item.Children) > 0 {
			out = append(out, leafMenus(item.Children)...)
			continue
		}
		out = append(out, item)
	}
	return out
}

func formatMenuLine(item views.Menu) string {
	page := firstNonEmpty(item.Route, item.View, item.Model, item.ID)
	if page == "" {
		return ""
	}
	label := firstNonEmpty(item.Label, item.LabelKey, item.ID, page)
	line := "- " + label + " -> page=" + page
	if item.View != "" && item.View != page {
		line += " view=" + item.View
	}
	if item.Model != "" {
		line += " model=" + item.Model
	}
	return line
}

func limitStringValues(values []string, max int) []string {
	if max <= 0 || len(values) <= max {
		return values
	}
	out := make([]string, 0, max+1)
	out = append(out, values[:max]...)
	out = append(out, fmt.Sprintf("+%d more", len(values)-max))
	return out
}

func clipText(value string, max int) string {
	cleaned := strings.Join(strings.Fields(value), " ")
	if max <= 0 || len(cleaned) <= max {
		return cleaned
	}
	cut := max - len(inlineEllipsis)
	if cut < 0 {
		cut = 0
	}
	for cut > 0 && (cleaned[cut]&0xC0) == 0x80 {
		cut--
	}
	return cleaned[:cut] + inlineEllipsis
}

type contextSection struct {
	maxChars int
	used     int
	lines    []string
}

func newContextSection(maxChars int) *contextSection {
	return &contextSection{maxChars: maxChars}
}

func (s *contextSection) add(line string) bool {
	line = strings.TrimRight(line, " \t\r\n")
	if line == "" {
		return true
	}
	cost := len(line)
	if len(s.lines) > 0 {
		cost++
	}
	if s.used+cost > s.maxChars {
		return false
	}
	s.lines = append(s.lines, line)
	s.used += cost
	return true
}

func (s *contextSection) String() string {
	return strings.Join(s.lines, "\n")
}
