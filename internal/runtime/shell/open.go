package shell

import (
	"fmt"
	"sort"
	"strings"
)

// cmdOpen builds a client-side navigation action for the SPA. The server only
// validates/parses the target; browser clients (web terminal, AI assistant)
// resolve semantic targets (model/form) against the live views/menus catalog
// and navigate the current tab or open a new one.
func cmdOpen(s *session, args []string) (string, any, error) {
	var (
		newTab bool
		create bool
		form   string
		id     string
		pos    []string
	)
	for i := 0; i < len(args); i++ {
		tok := args[i]
		switch {
		case tok == "--new-tab" || tok == "--tab":
			newTab = true
		case tok == "--new" || tok == "--create":
			create = true
		case tok == "--form" || strings.HasPrefix(tok, "--form="):
			val := strings.TrimPrefix(tok, "--form=")
			if tok == "--form" {
				if i+1 >= len(args) {
					return "", nil, fmt.Errorf("--form needs a view name")
				}
				i++
				val = args[i]
			}
			form = strings.TrimSpace(val)
		case strings.HasPrefix(tok, "--"):
			return "", nil, fmt.Errorf("unknown flag %s (flags: --new-tab, --new, --form=<view>)", tok)
		case strings.HasPrefix(tok, "id="):
			id = strings.TrimSpace(strings.TrimPrefix(tok, "id="))
		case strings.HasPrefix(tok, "form="):
			form = strings.TrimSpace(strings.TrimPrefix(tok, "form="))
		default:
			pos = append(pos, tok)
		}
	}
	if len(pos) == 0 {
		return "", nil, fmt.Errorf("usage: open <app> [page] | open <app>.<model> [id=<record>] [--new] [--form=<view>] [--new-tab]; use open . --new-tab for the current page")
	}

	first := strings.TrimSpace(pos[0])
	if first == "" {
		return "", nil, fmt.Errorf("open: empty target")
	}
	target := map[string]any{}
	var label string

	switch {
	case first == "." || strings.EqualFold(first, "current"):
		if len(pos) > 1 {
			return "", nil, fmt.Errorf("open .: unexpected arguments")
		}
		target["kind"] = "current"
		label = "current page"
	case strings.HasPrefix(first, "http://") || strings.HasPrefix(first, "https://"):
		return "", nil, fmt.Errorf("open: use an in-app path (e.g. /app/<app>/<page>), not an external URL")
	case strings.HasPrefix(first, "/"):
		if len(pos) > 1 {
			return "", nil, fmt.Errorf("open: unexpected arguments after path")
		}
		path := first
		if path != "/app" && !strings.HasPrefix(path, "/app/") {
			path = "/app" + path
		}
		target["kind"] = "path"
		target["path"] = path
		label = path
	case strings.Contains(first, "/"):
		if len(pos) > 1 {
			return "", nil, fmt.Errorf("open: unexpected arguments after path")
		}
		path := "/app/" + strings.TrimLeft(first, "/")
		target["kind"] = "path"
		target["path"] = path
		label = path
	case strings.Contains(first, "."):
		app, model, ok := strings.Cut(first, ".")
		app, model = strings.TrimSpace(app), strings.TrimSpace(model)
		if !ok || app == "" || model == "" || strings.Contains(model, ".") {
			return "", nil, fmt.Errorf("open: target must be <app>.<model>, got %q", first)
		}
		canonical, err := s.canonicalModel(app, model)
		if err != nil {
			return "", nil, err
		}
		model = canonical
		if len(pos) > 2 {
			return "", nil, fmt.Errorf("open: too many arguments")
		}
		if len(pos) == 2 {
			if id != "" {
				return "", nil, fmt.Errorf("open: record id given twice")
			}
			id = strings.TrimSpace(pos[1])
		}
		if create && id != "" {
			return "", nil, fmt.Errorf("open: --new cannot be combined with a record id")
		}
		switch {
		case create:
			target["kind"] = "create"
			target["app"] = app
			target["model"] = model
			if form != "" {
				target["form"] = form
			}
			label = "new " + app + "." + model
		case id != "":
			target["kind"] = "record"
			target["app"] = app
			target["model"] = model
			target["id"] = id
			if form != "" {
				target["form"] = form
			}
			label = app + "." + model + " id=" + id
		default:
			if form != "" {
				return "", nil, fmt.Errorf("open: form=<view> requires a record id or --new")
			}
			target["kind"] = "model"
			target["app"] = app
			target["model"] = model
			label = app + "." + model
		}
	default:
		if len(pos) > 2 {
			return "", nil, fmt.Errorf("open: too many arguments")
		}
		app := first
		if len(pos) == 2 {
			page := strings.TrimSpace(pos[1])
			if page == "" {
				return "", nil, fmt.Errorf("open: empty page")
			}
			target["kind"] = "page"
			target["app"] = app
			target["page"] = page
			label = app + " " + page
		} else {
			target["kind"] = "app"
			target["app"] = app
			label = app
		}
	}

	action := map[string]any{
		"type":   "open",
		"newTab": newTab,
		"target": target,
		"label":  label,
	}
	out := "open " + label
	if newTab {
		out += " in a new tab"
	}
	return out, map[string]any{"action": action}, nil
}

// canonicalModel maps a query/list alias (e.g. mines.boreholes) to the real
// model name (borehole) using the live catalog, and validates unknown models
// with the available list. When no executor is available (unit tests/help),
// the input is returned unchanged.
func (s *session) canonicalModel(app, model string) (string, error) {
	if s == nil || s.ex == nil || strings.TrimSpace(model) == "" {
		return model, nil
	}
	ops, err := s.catalog(app)
	if err != nil || len(ops) == 0 {
		return model, nil
	}
	models := map[string]struct{}{}
	for _, op := range ops {
		if op.Model != "" {
			models[op.Model] = struct{}{}
		}
	}
	if len(models) == 0 {
		return model, nil
	}
	if _, ok := models[model]; ok {
		return model, nil
	}
	for _, op := range ops {
		if op.Model != "" && (op.Name == model || op.Field == model) {
			return op.Model, nil
		}
	}
	lower := strings.ToLower(model)
	for m := range models {
		if pluralModel(m) == lower {
			return m, nil
		}
	}
	names := make([]string, 0, len(models))
	for m := range models {
		names = append(names, m)
	}
	sort.Strings(names)
	return "", fmt.Errorf("open: unknown model %q for app %s (known models: %s)", model, app, strings.Join(names, ", "))
}

func pluralModel(model string) string {
	model = strings.ToLower(strings.TrimSpace(model))
	if model == "" {
		return ""
	}
	if strings.HasSuffix(model, "y") && len(model) > 1 {
		prev := model[len(model)-2]
		if prev != 'a' && prev != 'e' && prev != 'i' && prev != 'o' && prev != 'u' {
			return model[:len(model)-1] + "ies"
		}
	}
	if strings.HasSuffix(model, "s") || strings.HasSuffix(model, "x") || strings.HasSuffix(model, "z") ||
		strings.HasSuffix(model, "ch") || strings.HasSuffix(model, "sh") {
		return model + "es"
	}
	return model + "s"
}
