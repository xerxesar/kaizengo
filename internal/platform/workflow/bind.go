package workflow

import (
	"encoding/json"
	"fmt"
	"strings"
)

func asMap(v any) map[string]any {
	switch m := v.(type) {
	case map[string]any:
		return cloneMap(m)
	case nil:
		return map[string]any{}
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return map[string]any{"result": fmt.Sprint(v)}
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil || out == nil {
		return map[string]any{"result": v}
	}
	return out
}

func cloneMap(in map[string]any) map[string]any {
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func bindArgs(templates, input map[string]any, outputs map[string]map[string]any) (map[string]any, error) {
	if len(templates) == 0 {
		return map[string]any{}, nil
	}
	out := make(map[string]any, len(templates))
	for k, v := range templates {
		s, ok := v.(string)
		if !ok {
			out[k] = v
			continue
		}
		if strings.HasPrefix(s, "$.") {
			val, err := lookup(s, input, outputs)
			if err != nil {
				return nil, fmt.Errorf("arg %s: %w", k, err)
			}
			out[k] = val
			continue
		}
		out[k] = v
	}
	return out, nil
}

func bindString(v string, input map[string]any, outputs map[string]map[string]any) string {
	if !strings.HasPrefix(v, "$.") {
		return v
	}
	got, err := lookup(v, input, outputs)
	if err != nil || got == nil {
		return ""
	}
	return fmt.Sprint(got)
}

func lookup(path string, input map[string]any, outputs map[string]map[string]any) (any, error) {
	parts := strings.Split(strings.TrimPrefix(path, "$."), ".")
	if len(parts) < 2 {
		return nil, fmt.Errorf("path %q needs a field", path)
	}
	switch parts[0] {
	case "input":
		return input[parts[1]], nil
	case "steps":
		if len(parts) < 3 {
			return nil, fmt.Errorf("path %q needs a step field", path)
		}
		step := outputs[parts[1]]
		if step == nil {
			return nil, fmt.Errorf("step %s has no output", parts[1])
		}
		return step[parts[2]], nil
	default:
		return nil, fmt.Errorf("path %q must start with $.input or $.steps", path)
	}
}
