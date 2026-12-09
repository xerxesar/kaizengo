package workflow

import (
	"encoding/json"
	"fmt"
	"strings"
)

func asMap(v any) map[string]any {
	switch m := v.(type) {
	case map[string]any:
		return unwrapRowMap(cloneMap(m))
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
	return unwrapRowMap(out)
}

// unwrapRowMap promotes a single created/updated row out of GraphQL-style envelopes
// ({ data: { appCommand: { id, ... } } }) so $.input.amount resolves on the row.
func unwrapRowMap(m map[string]any) map[string]any {
	if row, ok := asRowMap(m); ok {
		return row
	}
	if data, ok := m["data"].(map[string]any); ok {
		if row, ok := asRowMap(data); ok {
			return row
		}
	}
	return m
}

func asRowMap(m map[string]any) (map[string]any, bool) {
	if len(m) == 0 {
		return nil, false
	}
	if _, hasID := m["id"]; hasID {
		return m, true
	}
	if len(m) != 1 {
		return nil, false
	}
	for _, v := range m {
		row, ok := v.(map[string]any)
		if !ok {
			return nil, false
		}
		if _, hasID := row["id"]; hasID {
			return cloneMap(row), true
		}
	}
	return nil, false
}

func cloneMap(in map[string]any) map[string]any {
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

type bindEnv struct {
	input   map[string]any
	context map[string]any
	outputs map[string]map[string]any
}

func bindArgs(templates, input map[string]any, outputs map[string]map[string]any) (map[string]any, error) {
	return bindArgsEnv(bindEnv{input: input, outputs: outputs}, templates)
}

func bindArgsEnv(env bindEnv, templates map[string]any) (map[string]any, error) {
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
			val, err := lookupEnv(env, s)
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
	return bindStringEnv(bindEnv{input: input, outputs: outputs}, v)
}

func bindStringEnv(env bindEnv, v string) string {
	if !strings.HasPrefix(v, "$.") {
		return v
	}
	got, err := lookupEnv(env, v)
	if err != nil || got == nil {
		return ""
	}
	return fmt.Sprint(got)
}

func lookup(path string, input map[string]any, outputs map[string]map[string]any) (any, error) {
	return lookupEnv(bindEnv{input: input, outputs: outputs}, path)
}

func lookupEnv(env bindEnv, path string) (any, error) {
	parts := strings.Split(strings.TrimPrefix(path, "$."), ".")
	if len(parts) < 2 {
		return nil, fmt.Errorf("path %q needs a field", path)
	}
	switch parts[0] {
	case "input":
		val, ok := env.input[parts[1]]
		if !ok {
			return nil, fmt.Errorf("input field %q is missing", parts[1])
		}
		if len(parts) == 2 {
			return val, nil
		}
		return walkValue(val, parts[2:])
	case "context":
		root := env.context
		if root == nil {
			return nil, fmt.Errorf("run has no context")
		}
		val, ok := root[parts[1]]
		if !ok {
			return nil, fmt.Errorf("context field %q is missing", parts[1])
		}
		if len(parts) == 2 {
			return val, nil
		}
		return walkValue(val, parts[2:])
	case "steps":
		if len(parts) < 3 {
			return nil, fmt.Errorf("path %q needs a step field", path)
		}
		step := env.outputs[parts[1]]
		if step == nil {
			return nil, fmt.Errorf("step %s has no output", parts[1])
		}
		val, ok := step[parts[2]]
		if !ok {
			return nil, fmt.Errorf("step %s field %q is missing", parts[1], parts[2])
		}
		if len(parts) == 3 {
			return val, nil
		}
		return walkValue(val, parts[3:])
	default:
		return nil, fmt.Errorf("path %q must start with $.input, $.context, or $.steps", path)
	}
}

func walkValue(root any, parts []string) (any, error) {
	cur := root
	for _, part := range parts {
		switch m := cur.(type) {
		case map[string]any:
			val, ok := m[part]
			if !ok {
				return nil, fmt.Errorf("field %q is missing", part)
			}
			cur = val
		case map[string]string:
			val, ok := m[part]
			if !ok {
				return nil, fmt.Errorf("field %q is missing", part)
			}
			cur = val
		default:
			return nil, fmt.Errorf("field %q is missing", part)
		}
	}
	return cur, nil
}
