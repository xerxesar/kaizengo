package appspec

import "gopkg.in/yaml.v3"

func layoutYAMLHasKey(node *yaml.Node, key string) bool {
	if node == nil {
		return false
	}
	switch node.Kind {
	case yaml.MappingNode:
		for i := 0; i+1 < len(node.Content); i += 2 {
			if node.Content[i].Value == key {
				return true
			}
			if layoutYAMLHasKey(node.Content[i+1], key) {
				return true
			}
		}
	case yaml.SequenceNode:
		for _, child := range node.Content {
			if layoutYAMLHasKey(child, key) {
				return true
			}
		}
	}
	return false
}
