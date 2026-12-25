package appspec

import (
	"encoding/json"
	"strings"

	"gopkg.in/yaml.v3"
)

// WorkflowCriteria is a polish domain for condition steps (list Custom criteria format).
// YAML may be a native sequence or a JSON scalar.
type WorkflowCriteria json.RawMessage

func (c WorkflowCriteria) Raw() json.RawMessage {
	if len(c) == 0 {
		return nil
	}
	return json.RawMessage(c)
}

func (c WorkflowCriteria) Active() bool {
	return workflowCriteriaActive(c.Raw())
}

func (c *WorkflowCriteria) UnmarshalYAML(node *yaml.Node) error {
	if node == nil || node.Tag == "!!null" {
		*c = nil
		return nil
	}
	if node.Kind == yaml.ScalarNode {
		s := strings.TrimSpace(node.Value)
		if s == "" || s == "null" || s == "[]" {
			*c = nil
			return nil
		}
		*c = WorkflowCriteria(s)
		return nil
	}
	var v any
	if err := node.Decode(&v); err != nil {
		return err
	}
	if v == nil {
		*c = nil
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	*c = WorkflowCriteria(b)
	return nil
}

func (c WorkflowCriteria) MarshalYAML() (any, error) {
	if len(c) == 0 {
		return nil, nil
	}
	s := strings.TrimSpace(string(c))
	if s == "" || s == "null" {
		return nil, nil
	}
	var v any
	if err := json.Unmarshal(c, &v); err != nil {
		return string(c), nil
	}
	if arr, ok := v.([]any); ok && len(arr) == 0 {
		return nil, nil
	}
	return v, nil
}
