package appspec

import (
	"fmt"

	"gopkg.in/yaml.v3"
)

func parseScreenViewLayout(node *yaml.Node) (ViewLayoutSpec, error) {
	if node == nil {
		return ViewLayoutSpec{}, nil
	}
	switch node.Kind {
	case yaml.ScalarNode:
		var dir string
		if err := node.Decode(&dir); err != nil {
			return ViewLayoutSpec{}, err
		}
		return ViewLayoutSpec{Direction: dir}, nil
	case yaml.MappingNode:
		if spec, ok, err := viewLayoutFromLegacyMapping(node); ok || err != nil {
			return spec, err
		}
		var item screenLayoutItem
		if err := item.decodeRoot(node); err != nil {
			return ViewLayoutSpec{}, err
		}
		return item.toLayoutSpec(), nil
	default:
		return ViewLayoutSpec{}, fmt.Errorf("screen view must be a mapping or direction shorthand")
	}
}

func viewLayoutFromLegacyMapping(node *yaml.Node) (ViewLayoutSpec, bool, error) {
	var raw map[string]yaml.Node
	if err := node.Decode(&raw); err != nil {
		return ViewLayoutSpec{}, false, err
	}
	if _, hasRow := raw["row"]; hasRow {
		return ViewLayoutSpec{}, false, nil
	}
	if _, hasCol := raw["col"]; hasCol {
		return ViewLayoutSpec{}, false, nil
	}
	if _, hasCol := raw["column"]; hasCol {
		return ViewLayoutSpec{}, false, nil
	}
	var plain ViewLayoutSpec
	if err := node.Decode(&plain); err != nil {
		return ViewLayoutSpec{}, true, err
	}
	if plain.Direction != "" || plain.Component != "" || len(plain.Items) > 0 || plain.Size != "" || plain.Span != 0 {
		return plain, true, nil
	}
	return ViewLayoutSpec{}, false, nil
}

type screenLayoutItem struct {
	kind      string // row | col | component
	component string
	size      string
	span      int
	resizable bool
	children  []screenLayoutItem
}

func (s *screenLayoutItem) decodeRoot(node *yaml.Node) error {
	if node.Kind != yaml.MappingNode {
		return fmt.Errorf("screen view root must be a mapping")
	}
	var raw map[string]yaml.Node
	if err := node.Decode(&raw); err != nil {
		return err
	}
	for _, key := range []string{"row", "col", "column"} {
		child, ok := raw[key]
		if !ok {
			continue
		}
		if key == "column" {
			s.kind = "col"
		} else {
			s.kind = key
		}
		return s.decodeRegion(&child)
	}
	return fmt.Errorf("screen view requires row or col")
}

func (s *screenLayoutItem) decodeRegion(node *yaml.Node) error {
	switch node.Kind {
	case yaml.SequenceNode:
		for i := 0; i < len(node.Content); i++ {
			var child screenLayoutItem
			if err := child.decodeNode(node.Content[i]); err != nil {
				return err
			}
			s.children = append(s.children, child)
		}
		return nil
	case yaml.MappingNode:
		var raw map[string]yaml.Node
		if err := node.Decode(&raw); err != nil {
			return err
		}
		if n, ok := raw["resizable"]; ok {
			_ = n.Decode(&s.resizable)
		}
		itemsNode, ok := raw["items"]
		if !ok {
			return fmt.Errorf("%s region requires items or a sequence of children", s.kind)
		}
		if itemsNode.Kind != yaml.SequenceNode {
			return fmt.Errorf("%s items must be a sequence", s.kind)
		}
		for i := 0; i < len(itemsNode.Content); i++ {
			var child screenLayoutItem
			if err := child.decodeNode(itemsNode.Content[i]); err != nil {
				return err
			}
			s.children = append(s.children, child)
		}
		return nil
	default:
		return fmt.Errorf("%s region must be a sequence or mapping with items", s.kind)
	}
}

func (s *screenLayoutItem) decodeNode(node *yaml.Node) error {
	if node.Kind != yaml.MappingNode {
		return fmt.Errorf("screen view child must be a mapping")
	}
	var raw map[string]yaml.Node
	if err := node.Decode(&raw); err != nil {
		return err
	}
	for _, key := range []string{"row", "col", "column"} {
		if child, ok := raw[key]; ok {
			if key == "column" {
				s.kind = "col"
			} else {
				s.kind = key
			}
			return s.decodeRegion(&child)
		}
	}
	if comp, ok := raw["component"]; ok {
		s.kind = "component"
		_ = comp.Decode(&s.component)
		if n, ok := raw["size"]; ok {
			_ = n.Decode(&s.size)
		}
		if n, ok := raw["span"]; ok {
			_ = n.Decode(&s.span)
		}
		if s.component == "" {
			return fmt.Errorf("component id is required")
		}
		return nil
	}
	if field, ok := raw["field"]; ok {
		var name string
		_ = field.Decode(&name)
		if name == "" {
			return fmt.Errorf("field name is required")
		}
		return fmt.Errorf("screen view leaf %q is a model field; declare it on a form component view", name)
	}
	return fmt.Errorf("screen view child must be component, row, or col")
}

func (s screenLayoutItem) toLayoutSpec() ViewLayoutSpec {
	switch s.kind {
	case "component":
		return ViewLayoutSpec{Component: s.component, Size: s.size, Span: s.span}
	case "row", "col":
		dir := s.kind
		if dir == "col" {
			dir = "column"
		}
		out := ViewLayoutSpec{Direction: dir, Resizable: s.resizable}
		for _, child := range s.children {
			out.Items = append(out.Items, child.toLayoutSpec())
		}
		return out
	default:
		return ViewLayoutSpec{}
	}
}

func screenViewLooksLikeLayout(node *yaml.Node) bool {
	if node == nil || node.Kind != yaml.MappingNode {
		return node != nil && node.Kind == yaml.ScalarNode
	}
	var raw map[string]yaml.Node
	if node.Decode(&raw) != nil {
		return false
	}
	if _, ok := raw["row"]; ok {
		return true
	}
	if _, ok := raw["col"]; ok {
		return true
	}
	if _, ok := raw["direction"]; ok {
		return true
	}
	if _, ok := raw["component"]; ok {
		return true
	}
	return false
}
