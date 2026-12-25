package appspec

import (
	"fmt"
	"strings"

	"gopkg.in/yaml.v3"
)

func (v *ViewSpec) UnmarshalYAML(node *yaml.Node) error {
	if node == nil || node.Kind != yaml.MappingNode {
		return fmt.Errorf("view must be a mapping")
	}
	stripped, err := omitYAMLKeys(node, "view", "layout")
	if err != nil {
		return err
	}
	type viewSpecCore ViewSpec
	var core viewSpecCore
	if err := stripped.Decode(&core); err != nil {
		return err
	}
	*v = ViewSpec(core)
	v.FormView = nil
	v.Layout = ViewLayoutSpec{}

	if layoutNode := yamlMapValue(node, "layout"); layoutNode != nil {
		var legacy ViewLayoutSpec
		if err := layoutNode.Decode(&legacy); err != nil {
			return fmt.Errorf("layout: %w", err)
		}
		v.Layout = legacy
	}
	if viewNode := yamlMapValue(node, "view"); viewNode != nil {
		hasComponent := layoutYAMLHasKey(viewNode, "component")
		hasFormField := layoutYAMLHasKey(viewNode, "field") || layoutYAMLHasKey(viewNode, "group")
		if hasComponent && hasFormField {
			return fmt.Errorf("view cannot mix component slots with form fields at the same level")
		}
		screen := len(v.Components) > 0 || hasComponent || screenViewLooksLikeLayout(viewNode) && !hasFormField
		if screen {
			layout, err := parseScreenViewLayout(viewNode)
			if err != nil {
				return fmt.Errorf("view: %w", err)
			}
			v.Layout = layout
		} else {
			var form FormViewLayout
			if err := viewNode.Decode(&form); err != nil {
				return fmt.Errorf("view: %w", err)
			}
			v.FormView = form
		}
	}
	return nil
}

func (v ViewSpec) MarshalYAML() (any, error) {
	type viewSpecCore ViewSpec
	core := viewSpecCore(v)
	core.FormView = nil
	core.Layout = ViewLayoutSpec{}
	out, err := yaml.Marshal(core)
	if err != nil {
		return nil, err
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(out, &doc); err != nil {
		return nil, err
	}
	root := doc.Content[0]
	if !v.Layout.IsZero() {
		body, err := marshalScreenViewLayout(v.Layout)
		if err != nil {
			return nil, err
		}
		appendMapEntry(root, "view", body)
	} else if len(v.FormView) > 0 {
		body, err := v.FormView.MarshalYAML()
		if err != nil {
			return nil, err
		}
		appendMapEntry(root, "view", body)
	}
	return root, nil
}

func omitYAMLKeys(node *yaml.Node, keys ...string) (*yaml.Node, error) {
	if node == nil {
		return nil, nil
	}
	if node.Kind != yaml.MappingNode {
		return node, nil
	}
	omit := map[string]struct{}{}
	for _, k := range keys {
		omit[k] = struct{}{}
	}
	out := yaml.Node{Kind: yaml.MappingNode, Tag: node.Tag, Style: node.Style}
	for i := 0; i+1 < len(node.Content); i += 2 {
		key := node.Content[i].Value
		if _, skip := omit[key]; skip {
			continue
		}
		out.Content = append(out.Content, node.Content[i], node.Content[i+1])
	}
	return &out, nil
}

func yamlMapValue(node *yaml.Node, key string) *yaml.Node {
	if node == nil || node.Kind != yaml.MappingNode {
		return nil
	}
	for i := 0; i+1 < len(node.Content); i += 2 {
		if node.Content[i].Value == key {
			return node.Content[i+1]
		}
	}
	return nil
}

func appendMapEntry(mapNode *yaml.Node, key string, value any) {
	var valNode yaml.Node
	if err := valNode.Encode(value); err != nil {
		return
	}
	mapNode.Content = append(mapNode.Content, &yaml.Node{
		Kind:  yaml.ScalarNode,
		Tag:   "!!str",
		Value: key,
	}, &valNode)
}

func marshalScreenViewLayout(layout ViewLayoutSpec) (any, error) {
	if layout.Component != "" || len(layout.Items) == 0 {
		return layout, nil
	}
	dir := strings.TrimSpace(layout.Direction)
	if dir == "" {
		dir = "column"
	}
	if layout.Resizable || dir == "column" && len(layout.Items) > 0 {
		// Prefer col/row tree when resizable or modern spec.
		return marshalScreenRegion(dir, layout.Resizable, layout.Items)
	}
	return layout, nil
}

func screenLayoutYAMLKey(dir string) string {
	if dir == "column" {
		return "col"
	}
	return dir
}

func marshalScreenRegion(dir string, resizable bool, items []ViewLayoutSpec) (any, error) {
	key := screenLayoutYAMLKey(dir)
	children := make([]any, 0, len(items))
	for _, item := range items {
		if item.Component != "" {
			m := map[string]any{"component": item.Component}
			if item.Size != "" {
				m["size"] = item.Size
			}
			if item.Span > 0 {
				m["span"] = item.Span
			}
			children = append(children, m)
			continue
		}
		subDir := item.Direction
		if subDir == "" {
			subDir = "column"
		}
		nested, err := marshalScreenRegion(subDir, item.Resizable, item.Items)
		if err != nil {
			return nil, err
		}
		children = append(children, map[string]any{screenLayoutYAMLKey(subDir): nested})
	}
	if resizable || len(children) > 0 && needsItemsWrapper(children) {
		body := map[string]any{"items": children}
		if resizable {
			body["resizable"] = true
		}
		return map[string]any{key: body}, nil
	}
	return map[string]any{key: children}, nil
}

func needsItemsWrapper(children []any) bool {
	_, ok := children[0].(map[string]any)
	return ok
}
