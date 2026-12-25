package appspec

import (
	"fmt"

	"gopkg.in/yaml.v3"
)

// FormViewLayout is the root layout tree for a form (yaml `view:`).
type FormViewLayout []ViewFormItem

// UnmarshalYAML accepts a layout sequence, a single col/row node, or a mapping with a col/row key.
func (f *FormViewLayout) UnmarshalYAML(value *yaml.Node) error {
	if value == nil {
		return nil
	}
	switch value.Kind {
	case yaml.SequenceNode:
		var items []ViewFormItem
		if err := value.Decode(&items); err != nil {
			return err
		}
		*f = items
		return nil
	case yaml.MappingNode:
		var item ViewFormItem
		if err := value.Decode(&item); err != nil {
			return err
		}
		*f = []ViewFormItem{item}
		return nil
	default:
		return fmt.Errorf("form view must be a mapping or sequence")
	}
}

func (f FormViewLayout) MarshalYAML() (any, error) {
	if len(f) == 0 {
		return nil, nil
	}
	if len(f) == 1 {
		return f[0], nil
	}
	return []ViewFormItem(f), nil
}

// RootItems returns top-level layout nodes for rendering, unwrapping a lone col/row shell when present.
func (f FormViewLayout) RootItems() (layout string, items []ViewFormItem) {
	items = append([]ViewFormItem(nil), f...)
	layout = "col"
	if len(items) == 1 {
		switch items[0].Kind {
		case FormItemCol:
			return "col", append([]ViewFormItem(nil), items[0].Children...)
		case FormItemRow:
			return "row", append([]ViewFormItem(nil), items[0].Children...)
		}
	}
	return layout, items
}
