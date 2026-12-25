package shell

import (
	"encoding/json"
	"fmt"
	"strings"
)

type exportFormat struct {
	name string
	mime string
	ext  string
}

// cmdExport runs a catalog query/list operation and exports its rows as CSV or
// JSON. The generated file is returned both as command output (for native CLI
// redirects/stdout) and as a browser download action for the web terminal/AI.
func cmdExport(s *session, args []string) (string, any, error) {
	if len(args) == 0 {
		return "", nil, fmt.Errorf("usage: export <app.list> [key=value …] [--fields a,b] [--all] [--format csv|json]")
	}
	format := "csv"
	formatSet := false
	rest := make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		tok := args[i]
		switch {
		case tok == "--format" || strings.HasPrefix(tok, "--format="):
			val := strings.TrimPrefix(tok, "--format=")
			if tok == "--format" {
				if i+1 >= len(args) {
					return "", nil, fmt.Errorf("--format needs csv or json")
				}
				i++
				val = args[i]
			}
			val = strings.ToLower(strings.TrimSpace(val))
			if val != "csv" && val != "json" {
				return "", nil, fmt.Errorf("unknown export format %q (use csv or json)", val)
			}
			format = val
			formatSet = true
		case tok == "--csv":
			format = "csv"
			formatSet = true
		default:
			rest = append(rest, tok)
		}
	}
	if len(rest) == 0 {
		return "", nil, fmt.Errorf("usage: export <app.list> [key=value …] [--fields a,b] [--all] [--format csv|json]")
	}
	op, err := s.resolve(rest[0])
	if err != nil {
		return "", nil, err
	}
	if op.Kind != "query" {
		return "", nil, fmt.Errorf("%s.%s is a command; export expects a list/query operation", op.App, op.Name)
	}
	inv, err := parseInvocation(op, rest[1:])
	if err != nil {
		return "", nil, err
	}
	if inv.json && !formatSet {
		format = "json"
	}
	doc, vars := inv.document(op)
	data, err := s.ex.Exec(s.ctx, doc, vars)
	if err != nil {
		return "", nil, err
	}
	value := data[op.Field]
	rows, ok := exportRows(value)
	if !ok {
		return "", nil, fmt.Errorf("%s.%s did not return rows (got %T)", op.App, op.Name, value)
	}
	columns := inv.columns(op)
	if len(columns) == 0 {
		return "", nil, fmt.Errorf("%s.%s has no exportable fields", op.App, op.Name)
	}
	ext := exportFormat{name: format}
	if format == "json" {
		ext.mime, ext.ext = "application/json;charset=utf-8", ".json"
	} else {
		ext.mime, ext.ext = "text/csv;charset=utf-8", ".csv"
	}
	content := serializeExportRows(format, columns, rows)
	base := op.App + "." + op.Name
	if op.Model != "" {
		base = op.App + "." + op.Model
	}
	filename := sanitizeExportName(base) + ext.ext
	action := map[string]any{
		"type":     "download",
		"format":   format,
		"filename": filename,
		"mime":     ext.mime,
		"content":  content,
	}
	return content, map[string]any{
		"action":   action,
		"format":   format,
		"filename": filename,
		"columns":  columns,
		"rows":     len(rows),
	}, nil
}

func exportRows(value any) ([]map[string]any, bool) {
	switch t := value.(type) {
	case []any:
		out := make([]map[string]any, 0, len(t))
		for _, item := range t {
			rec, ok := item.(map[string]any)
			if !ok {
				return nil, false
			}
			out = append(out, rec)
		}
		return out, true
	case map[string]any:
		return []map[string]any{t}, true
	default:
		return nil, false
	}
}

func serializeExportRows(format string, columns []string, rows []map[string]any) string {
	if format == "json" {
		out := make([]map[string]string, 0, len(rows))
		for _, row := range rows {
			item := make(map[string]string, len(columns))
			for _, col := range columns {
				item[col] = exportCell(row[col])
			}
			out = append(out, item)
		}
		b, err := json.MarshalIndent(out, "", "  ")
		if err != nil {
			return "[]"
		}
		return "\uFEFF" + string(b) + "\n"
	}
	var b strings.Builder
	b.WriteString("\uFEFF")
	b.WriteString(exportCSVLine(columns))
	for _, row := range rows {
		values := make([]string, len(columns))
		for i, col := range columns {
			values[i] = exportCell(row[col])
		}
		b.WriteString(exportCSVLine(values))
	}
	return b.String()
}

func exportCSVLine(values []string) string {
	parts := make([]string, len(values))
	for i, v := range values {
		parts[i] = exportCSVCell(v)
	}
	return strings.Join(parts, ",") + "\r\n"
}

func exportCSVCell(value string) string {
	if strings.ContainsAny(value, ",\"\r\n") ||
		strings.HasPrefix(value, " ") || strings.HasSuffix(value, " ") {
		return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
	}
	return value
}

func exportCell(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	case []any:
		parts := make([]string, len(t))
		for i, item := range t {
			parts[i] = exportCell(item)
		}
		return strings.Join(parts, ", ")
	case map[string]any:
		b, err := json.Marshal(t)
		if err != nil {
			return fmt.Sprint(t)
		}
		return string(b)
	default:
		return fmt.Sprint(t)
	}
}

func sanitizeExportName(name string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.TrimSpace(name) {
		ok := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-'
		if ok {
			b.WriteRune(r)
			lastDash = false
		} else if !lastDash {
			b.WriteRune('-')
			lastDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		return "export"
	}
	return out
}
