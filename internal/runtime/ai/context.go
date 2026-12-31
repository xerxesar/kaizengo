package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/runtime/extension"
	"kaizengo/internal/runtime/shell"
)

const (
	maxBaseRuntimeContextChars   = 18000
	maxRuntimeContextChars       = 22000
	maxCommandsSectionChars      = 2000
	maxAppsSectionChars          = 6000
	maxModelFieldsSectionChars   = 2400
	maxCurrentAppSectionChars    = 6000
	maxMenusSectionChars         = 1000
	maxAppAISectionChars         = 1800
	maxAppAIInstructionChars     = 1200
	maxAppAIItemChars            = 200
	maxFocusedAppSectionChars    = 8000
	maxFocusedModels             = 16
	maxRelationsSectionChars     = 1200
	maxSkillsSectionChars        = 1200
	maxSkillDescriptionChars     = 140
	maxSkillWhenChars            = 160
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
	return buildRuntimeContextWithQuery(ctx, host, pc, "")
}

func buildRuntimeContextWithQuery(ctx context.Context, host *module.Host, pc *pageContext, query string) string {
	currentApp := ""
	if pc != nil {
		currentApp = strings.TrimSpace(pc.App)
	}
	data := collectRuntimeContext(ctx, host, currentApp)
	currentModel := resolveCurrentModel(data, currentApp, pc)
	focusApps := mentionedApps(data, query, currentApp)
	parts := []string{formatRuntimeContextFocused(data, currentApp, currentModel, focusApps, query)}
	if recordContext := buildRecordContext(ctx, host, pc); recordContext != "" {
		parts = append(parts, recordContext)
	}
	if memoryContext := buildMemoryContext(ctx, host); memoryContext != "" {
		parts = append(parts, memoryContext)
	}
	return truncateText(strings.Join(parts, "\n\n"), maxRuntimeContextChars)
}

// mentionedApps finds accessible apps referenced in the user's request —
// directly by app name/title or indirectly by a model name (for example
// "boreholes" implies the mines app) — so their operations/fields are focused
// into context without discovery calls.
func mentionedApps(data runtimeContextData, query, currentApp string) []string {
	tokens := queryWordStems(query)
	if len(tokens) == 0 {
		return nil
	}
	names := make([]string, 0, len(data.apps))
	for name := range data.apps {
		names = append(names, name)
	}
	sort.Strings(names)
	focus := make([]string, 0, 2)
	for _, name := range names {
		if len(focus) >= 2 {
			break
		}
		if name == currentApp || len(name) < 3 {
			continue
		}
		info := data.apps[name]
		if tokens[wordStem(name)] || (info.title != "" && tokens[wordStem(info.title)]) {
			focus = append(focus, name)
			continue
		}
		if info.hasSpec {
			for _, model := range info.spec.Models {
				if len(model.Name) >= 3 && tokens[wordStem(model.Name)] {
					focus = append(focus, name)
					break
				}
			}
		}
	}
	return focus
}

func queryWordStems(query string) map[string]bool {
	out := map[string]bool{}
	for _, part := range strings.FieldsFunc(strings.ToLower(query), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	}) {
		if len(part) < 2 {
			continue
		}
		out[wordStem(part)] = true
	}
	return out
}

func wordStem(word string) string {
	trimmed := strings.ToLower(strings.TrimSpace(word))
	if len(trimmed) > 3 && strings.HasSuffix(trimmed, "s") {
		return strings.TrimSuffix(trimmed, "s")
	}
	return trimmed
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
	return formatRuntimeContextFocused(data, currentApp, currentModel, nil, "")
}

func formatRuntimeContextFocused(data runtimeContextData, currentApp, currentModel string, focusApps []string, query string) string {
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
	if currentApp != "" && currentModel == "" {
		if info, ok := data.apps[currentApp]; ok && info.hasSpec && len(info.spec.Models) > 0 {
			add(formatFocusedAppSection(data, opsByApp[currentApp], currentApp, query))
		} else {
			add(formatCurrentAppSection(data, opsByApp[currentApp], currentApp, currentModel))
		}
	} else {
		add(formatCurrentAppSection(data, opsByApp[currentApp], currentApp, currentModel))
	}
	for _, app := range focusApps {
		if app == "" || app == currentApp {
			continue
		}
		add(formatFocusedAppSection(data, opsByApp[app], app, query))
		add(formatCurrentAppAISection(data, app))
	}
	add(formatCurrentAppAISection(data, currentApp))
	add(formatRelationsSection(data, currentApp, currentModel))
	add(formatModelFieldsSection(data, currentApp, currentModel))
	add(formatMenusSection(data.menus, currentApp))
	add(formatSkillsSection(data))

	return truncateText(strings.Join(sections, "\n\n"), maxBaseRuntimeContextChars)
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

func formatFocusedAppSection(data runtimeContextData, ops []engine.Operation, app, query string) string {
	info, ok := data.apps[app]
	if !ok || len(ops) == 0 {
		return ""
	}
	section := newContextSection(maxFocusedAppSectionChars)
	section.add(fmt.Sprintf("App `%s`%s focused schema — use these exact fields, lifecycle transitions, operations, and args before calling describe:", app, titleSuffix(info)))
	if !info.hasSpec || len(info.spec.Models) == 0 {
		for _, op := range prioritizeQueryOps(ops, query) {
			if !section.add(formatCompactOperation(op)) {
				break
			}
		}
		return section.String()
	}

	models := focusedModelsForQuery(info.spec, query)
	// Emit every selected model's fields + lifecycle first so operation lines
	// can never crowd out the schema needed to choose valid fields/values.
	fieldsTruncated := false
	for _, model := range models {
		fieldLines := compactModelFieldLines(model, info.name)
		for i, line := range fieldLines {
			prefix := "  "
			if i == 0 {
				prefix = fmt.Sprintf("- model `%s` fields: ", model.Name)
			}
			if !section.add(prefix + line) {
				fieldsTruncated = true
				break
			}
		}
		if fieldsTruncated {
			break
		}
		if cols := engine.GroupableFieldNames(model); len(cols) > 0 {
			section.add(fmt.Sprintf("- model `%s` groupBy/orderBy fields: %s", model.Name, strings.Join(cols, ", ")))
		}
	}
	if fieldsTruncated {
		section.add(fmt.Sprintf("(more model fields omitted; run `describe <app.op>` for the exact fields of an operation)"))
	}
	// Then add operations for the selected models.
	for _, model := range models {
		modelOps := operationsForModel(ops, model.Name)
		if len(modelOps) == 0 {
			continue
		}
		for _, op := range modelOps {
			if !section.add(formatCompactOperation(op)) {
				section.add(fmt.Sprintf("(more operations omitted; run `ls %s` or `describe <app.op>`)", app))
				return section.String()
			}
		}
	}
	if len(section.lines) <= 1 {
		for _, op := range prioritizeQueryOps(ops, query) {
			if !section.add(formatCompactOperation(op)) {
				break
			}
		}
	}
	return section.String()
}

func compactModelFieldLines(model appspec.ModelSpec, appName string) []string {
	lines := make([]string, 0, 4)
	var current strings.Builder
	flush := func() {
		if current.Len() > 0 {
			lines = append(lines, current.String())
			current.Reset()
		}
	}
	for _, field := range model.Fields {
		if strings.TrimSpace(field.Name) == "" {
			continue
		}
		descriptor := formatCompactModelField(field, appName)
		if current.Len() > 0 && current.Len()+2+len(descriptor) > 900 {
			flush()
		}
		if current.Len() > 0 {
			current.WriteString("; ")
		}
		current.WriteString(descriptor)
	}
	flush()
	if lifecycle, ok := model.LifecycleField(); ok && lifecycle.Lifecycle != nil && len(lifecycle.Lifecycle.Transitions) > 0 {
		lines = append(lines, formatLifecycleTransitions(lifecycle.Name, lifecycle.Lifecycle.Transitions)...)
	}
	if len(lines) == 0 {
		return nil
	}
	return lines
}

func formatLifecycleTransitions(fieldName string, transitions []appspec.TransitionSpec) []string {
	parts := make([]string, 0, len(transitions))
	for _, transition := range transitions {
		from := strings.Join(transition.From, "|")
		to := strings.Join(transition.To, "|")
		command := strings.TrimSpace(transition.Command)
		if command == "" {
			command = transition.Key()
		}
		parts = append(parts, fmt.Sprintf("%s→%s(%s)", from, to, command))
	}
	text := fmt.Sprintf("lifecycle %s: %s", fieldName, strings.Join(parts, ", "))
	return wrapContextLine(text, 900)
}

func wrapContextLine(text string, max int) []string {
	if max <= 0 || len(text) <= max {
		return []string{text}
	}
	words := strings.Fields(text)
	lines := make([]string, 0, len(words)/8+1)
	var current strings.Builder
	for _, word := range words {
		if current.Len() > 0 && current.Len()+1+len(word) > max {
			lines = append(lines, current.String())
			current.Reset()
		}
		if current.Len() > 0 {
			current.WriteString(" ")
		}
		current.WriteString(word)
	}
	if current.Len() > 0 {
		lines = append(lines, current.String())
	}
	return lines
}

func formatCompactModelField(field appspec.FieldSpec, appName string) string {
	var b strings.Builder
	b.WriteString(field.Name)
	if field.Required {
		b.WriteString("!")
	}
	typeName := strings.TrimSpace(field.Type)
	if ref, ok := field.ResolveRelation(appName); ok && field.IsRelation() {
		typeName = "->" + ref.App + "." + ref.Model
	}
	if typeName == "" {
		typeName = "string"
	}
	b.WriteString(":")
	b.WriteString(typeName)
	if len(field.Values) > 0 {
		b.WriteString("[")
		b.WriteString(strings.Join(limitStringValues(field.Values, 8), "|"))
		b.WriteString("]")
	}
	appendValidationBounds(&b, field.Validate)
	if field.Readonly {
		b.WriteString(" ro")
	}
	if field.Compute != "" || field.Related != "" {
		b.WriteString(" calc")
	}
	return b.String()
}

func appendValidationBounds(b *strings.Builder, v appspec.ValidateSpec) {
	bounds := make([]string, 0, 2)
	if v.Min != nil && v.Max != nil {
		bounds = append(bounds, fmt.Sprintf("%d..%d", *v.Min, *v.Max))
	} else if v.Min != nil {
		bounds = append(bounds, fmt.Sprintf(">=%d", *v.Min))
	} else if v.Max != nil {
		bounds = append(bounds, fmt.Sprintf("<=%d", *v.Max))
	}
	if v.MinLength > 0 && v.MaxLength > 0 {
		bounds = append(bounds, fmt.Sprintf("len %d..%d", v.MinLength, v.MaxLength))
	} else if v.MinLength > 0 {
		bounds = append(bounds, fmt.Sprintf("len>=%d", v.MinLength))
	} else if v.MaxLength > 0 {
		bounds = append(bounds, fmt.Sprintf("len<=%d", v.MaxLength))
	}
	if v.Pattern != "" {
		bounds = append(bounds, "pattern="+clipText(v.Pattern, 60))
	}
	if len(bounds) > 0 {
		b.WriteString("(")
		b.WriteString(strings.Join(bounds, ", "))
		b.WriteString(")")
	}
}

func titleSuffix(info contextApp) string {
	if strings.TrimSpace(info.title) != "" && !strings.EqualFold(info.title, info.name) {
		return " (" + strings.TrimSpace(info.title) + ")"
	}
	return ""
}

func focusedModelsForQuery(spec appspec.AppSpec, query string) []appspec.ModelSpec {
	tokens := queryWordStems(query)
	matched := make([]appspec.ModelSpec, 0)
	other := make([]appspec.ModelSpec, 0)
	for _, model := range spec.Models {
		name := strings.ToLower(strings.TrimSpace(model.Name))
		if name != "" && tokens[wordStem(name)] {
			matched = append(matched, model)
			continue
		}
		other = append(other, model)
	}
	out := matched
	if len(out) == 0 {
		// No model named directly: prefer workflow-bearing (lifecycle) and
		// richer models over small reference catalogs.
		sort.SliceStable(other, func(i, j int) bool {
			li := hasLifecycle(other[i])
			lj := hasLifecycle(other[j])
			if li != lj {
				return li
			}
			if len(other[i].Fields) != len(other[j].Fields) {
				return len(other[i].Fields) > len(other[j].Fields)
			}
			return other[i].Name < other[j].Name
		})
		out = other
	}
	if len(out) > maxFocusedModels {
		out = out[:maxFocusedModels]
	}
	return out
}

func hasLifecycle(model appspec.ModelSpec) bool {
	field, ok := model.LifecycleField()
	return ok && field.Lifecycle != nil && len(field.Lifecycle.Transitions) > 0
}

func operationsForModel(ops []engine.Operation, model string) []engine.Operation {
	selected := make([]engine.Operation, 0, 8)
	for _, op := range ops {
		if !strings.EqualFold(strings.TrimSpace(op.Model), strings.TrimSpace(model)) {
			continue
		}
		if strings.HasSuffix(op.Name, "Groups") {
			continue
		}
		selected = append(selected, op)
	}
	if len(selected) > 12 {
		selected = selected[:12]
	}
	return selected
}

func prioritizeQueryOps(ops []engine.Operation, query string) []engine.Operation {
	lower := strings.ToLower(query)
	out := make([]engine.Operation, 0, len(ops))
	matched := make([]engine.Operation, 0)
	for _, op := range ops {
		if strings.HasSuffix(op.Name, "Groups") {
			continue
		}
		if lower != "" && strings.Contains(lower, strings.ToLower(op.Name)) {
			matched = append(matched, op)
			continue
		}
		out = append(out, op)
	}
	return append(matched, out...)
}

func formatCompactOperation(op engine.Operation) string {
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
	args := make([]string, 0, len(op.Args))
	for _, arg := range op.Args {
		switch arg.Name {
		case "domain", "q", "searchIn", "groupBy", "orderBy", "page", "pageSize":
			continue
		}
		text := arg.Name
		if arg.Required {
			text += "*"
		}
		if len(arg.Values) > 0 {
			text += "[" + strings.Join(limitStringValues(arg.Values, 6), "|") + "]"
		}
		if len(arg.InputFields) > 0 {
			names := make([]string, 0, len(arg.InputFields))
			for _, f := range arg.InputFields {
				if len(names) >= 10 {
					break
				}
				names = append(names, f.Name)
			}
			text += "{" + strings.Join(names, ",") + "}"
		}
		args = append(args, text)
	}
	if len(args) > 0 {
		b.WriteString(" args: ")
		b.WriteString(strings.Join(args, ", "))
	}
	if op.Kind == engine.KindQuery && len(op.ReturnFields) > 0 {
		b.WriteString(" -> fields: ")
		b.WriteString(strings.Join(limitStringValues(op.ReturnFields, 24), ", "))
		if len(op.ReturnFields) > 24 {
			fmt.Fprintf(&b, " (+%d more; describe %s.%s)", len(op.ReturnFields)-24, op.App, op.Name)
		}
	}
	return clipText(b.String(), 520)
}

func minIntValue(a, b int) int {
	if a < b {
		return a
	}
	return b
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
		if len(op.ReturnFields) > maxReturnFieldNames {
			fmt.Fprintf(&b, " (+%d more; describe %s.%s)", len(op.ReturnFields)-maxReturnFieldNames, op.App, op.Name)
		}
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
	if cols := engine.GroupableFieldNames(model); len(cols) > 0 {
		section.add("- groupBy/orderBy fields (stored columns only): " + strings.Join(cols, ", "))
	}
	if lifecycle, ok := model.LifecycleField(); ok && lifecycle.Lifecycle != nil && len(lifecycle.Lifecycle.Transitions) > 0 {
		for _, line := range formatLifecycleTransitions(lifecycle.Name, lifecycle.Lifecycle.Transitions) {
			if !section.add("- " + line) {
				break
			}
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
	if field.Validate.Min != nil {
		attrs = append(attrs, fmt.Sprintf("min=%d", *field.Validate.Min))
	}
	if field.Validate.Max != nil {
		attrs = append(attrs, fmt.Sprintf("max=%d", *field.Validate.Max))
	}
	if field.Validate.MinLength > 0 {
		attrs = append(attrs, fmt.Sprintf("minLength=%d", field.Validate.MinLength))
	}
	if field.Validate.MaxLength > 0 {
		attrs = append(attrs, fmt.Sprintf("maxLength=%d", field.Validate.MaxLength))
	}
	if field.Validate.Pattern != "" {
		attrs = append(attrs, "pattern="+field.Validate.Pattern)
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
