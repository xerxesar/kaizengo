package appspec

import (
	"fmt"
	"strings"

	"kaizengo/internal/domain/acl"
)

// commandReturnIsScalar reports whether returns is a non-model CQRS return hint.
func commandReturnIsScalar(returns string) bool {
	switch strings.TrimSpace(returns) {
	case "", "bool", "boolean", "int", "string":
		return true
	default:
		return strings.HasSuffix(returns, "[]")
	}
}

// PatchModel returns the model updated by a command with explicit args (partial patch).
// Generic update: shorthand without args still uses writable model fields only.
func (c CommandSpec) PatchModel(models map[string]struct{}) (string, bool) {
	if len(c.Args) == 0 || strings.TrimSpace(c.Create) != "" || strings.TrimSpace(c.Delete) != "" {
		return "", false
	}
	if u := strings.TrimSpace(c.Update); u != "" {
		if _, ok := models[u]; ok {
			return u, true
		}
		return "", false
	}
	if !commandPatchHasID(c.Args) {
		return "", false
	}
	// id-only commands (dismissRun, cancel, …) are custom handlers, not model patches.
	if commandPatchFieldCount(c.Args) == 0 {
		return "", false
	}
	r := strings.TrimSpace(c.Returns)
	if r == "" || commandReturnIsScalar(r) {
		return "", false
	}
	if _, ok := models[r]; ok {
		return r, true
	}
	return "", false
}

func validateCommandPatchArgs(c CommandSpec, model ModelSpec) error {
	byName := map[string]FieldSpec{}
	for _, f := range model.Fields {
		byName[f.Name] = f
	}
	hasID := false
	for _, a := range c.Args {
		if a.Name == "id" {
			hasID = true
			if !a.Required {
				return fmt.Errorf("command %q: patch arg id must be required", c.Name)
			}
			continue
		}
		mf, ok := byName[a.Name]
		if !ok || mf.Computed() || !mf.Stored() {
			return fmt.Errorf("command %q arg %q: not a stored field on model %q", c.Name, a.Name, model.Name)
		}
		if len(a.Values) > 0 && mf.IsEnum() {
			for _, v := range a.Values {
				if !fieldEnumContains(mf.Values, v) {
					return fmt.Errorf("command %q arg %q: value %q is not allowed on model %q", c.Name, a.Name, v, model.Name)
				}
			}
		}
	}
	if !hasID {
		return fmt.Errorf("command %q: patch commands require arg id", c.Name)
	}
	return nil
}

func commandPatchHasID(args []FieldSpec) bool {
	for _, a := range args {
		if a.Name == "id" && a.Required {
			return true
		}
	}
	return false
}

func commandPatchFieldCount(args []FieldSpec) int {
	n := 0
	for _, a := range args {
		if a.Name != "id" {
			n++
		}
	}
	return n
}

func validateCommandCriteria(name string, criteria WorkflowCriteria) error {
	if !criteria.Active() {
		return nil
	}
	if _, err := acl.ParseDomainExpr(string(criteria.Raw())); err != nil {
		return fmt.Errorf("command %q criteria: %w", name, err)
	}
	return nil
}

func fieldEnumContains(values []string, want string) bool {
	for _, v := range values {
		if v == want {
			return true
		}
	}
	return false
}
