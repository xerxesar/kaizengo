package appspec

import (
	"fmt"
	"strings"
)

// RelationGroupSpec configures one branch in a form relations tree.
type RelationGroupSpec struct {
	ID          string `yaml:"id,omitempty"`
	Label       string `yaml:"label,omitempty"`
	LabelKey    string `yaml:"labelKey,omitempty"`
	Field       string `yaml:"field,omitempty"`
	Target      string `yaml:"target,omitempty"` // app.model for scalar id or query-backed groups
	Query       string `yaml:"query,omitempty"`  // list query field name (app-prefixed or local)
	Domain      any    `yaml:"domain,omitempty"`
	ParentLink  string `yaml:"parentLink,omitempty"`
	LabelField  string `yaml:"labelField,omitempty"`
	ItemForm    string `yaml:"itemForm,omitempty"`
	ItemList    string `yaml:"itemList,omitempty"`
	ItemOpen    string `yaml:"itemOpen,omitempty"` // auto | inline | dialog | navigate
	OpenMode    string `yaml:"openMode,omitempty"` // auto | form | list
	Depth       int    `yaml:"depth,omitempty"`    // hierarchy levels shown for this group
	Levels      int    `yaml:"levels,omitempty"`   // alias for depth
	DefaultOpen bool   `yaml:"defaultOpen,omitempty"`
	Hidden      bool   `yaml:"hidden,omitempty"`
}

// RelationsMode controls how RelationGroupSpec merges with auto-discovered groups.
type RelationsMode string

const (
	RelationsModeAll      RelationsMode = "all"
	RelationsModeExplicit RelationsMode = "explicit"
)

// RelationsModeValue reads all | explicit from a component or view spec.
func RelationsModeValue(mode string) RelationsMode {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "explicit":
		return RelationsModeExplicit
	default:
		return RelationsModeAll
	}
}

func (c ViewComponentSpec) relationsMode() RelationsMode {
	return RelationsModeValue(c.RelationsMode)
}

// RelationDepth resolves explicit depth/levels with a fallback, minimum 1.
func RelationDepth(depth, levels, fallback int) int {
	if depth > 0 {
		return depth
	}
	if levels > 0 {
		return levels
	}
	if fallback > 0 {
		return fallback
	}
	return 1
}

func validateRelationGroups(view string, groups []RelationGroupSpec) error {
	seen := map[string]struct{}{}
	for _, g := range groups {
		id := strings.TrimSpace(g.ID)
		if id == "" {
			id = strings.TrimSpace(g.Field)
		}
		if id == "" {
			return fmt.Errorf("view %q relation group requires id or field", view)
		}
		if _, ok := seen[id]; ok {
			return fmt.Errorf("view %q duplicate relation group %q", view, id)
		}
		seen[id] = struct{}{}
	}
	return nil
}

// AutoRelationGroups builds default relation branches from model relation fields.
func AutoRelationGroups(app AppSpec, parent ModelSpec) []RelationGroupSpec {
	var out []RelationGroupSpec
	for _, f := range parent.Fields {
		if f.Computed() {
			continue
		}
		switch f.CanonicalType() {
		case TypeOne2Many, TypeMany2One, TypeMany2Many:
			out = append(out, RelationGroupSpec{
				ID:    f.Name,
				Field: f.Name,
				Label: humanFieldLabel(f.Name),
			})
		}
	}
	if authorGroup := authorRelationGroup(app); authorGroup != nil {
		out = append(out, *authorGroup)
	}
	return out
}

func humanFieldLabel(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return ""
	}
	parts := strings.Split(name, "_")
	for i, p := range parts {
		if p == "" {
			continue
		}
		parts[i] = strings.ToUpper(p[:1]) + p[1:]
	}
	return strings.Join(parts, " ")
}

func authorRelationGroup(app AppSpec) *RelationGroupSpec {
	for _, d := range app.Depends {
		if d == "identity" {
			return &RelationGroupSpec{
				ID: "authorId", Field: "authorId", LabelKey: "k.relations.creator",
				Target: "identity.user", LabelField: "email", OpenMode: "form",
			}
		}
	}
	return nil
}

// MergeRelationGroups applies explicit relation config on top of auto groups.
func MergeRelationGroups(mode RelationsMode, auto []RelationGroupSpec, explicit []RelationGroupSpec) []RelationGroupSpec {
	if mode == RelationsModeExplicit {
		return append([]RelationGroupSpec(nil), explicit...)
	}
	byID := map[string]RelationGroupSpec{}
	order := []string{}
	for _, g := range auto {
		id := groupKey(g)
		byID[id] = g
		order = append(order, id)
	}
	for _, g := range explicit {
		id := groupKey(g)
		if g.Hidden {
			delete(byID, id)
			continue
		}
		base := byID[id]
		byID[id] = overlayRelationGroup(base, g)
		if _, ok := indexOf(order, id); !ok {
			order = append(order, id)
		}
	}
	out := make([]RelationGroupSpec, 0, len(byID))
	for _, id := range order {
		if g, ok := byID[id]; ok {
			out = append(out, g)
		}
	}
	return out
}

func groupKey(g RelationGroupSpec) string {
	if id := strings.TrimSpace(g.ID); id != "" {
		return id
	}
	return strings.TrimSpace(g.Field)
}

func indexOf(list []string, want string) (int, bool) {
	for i, v := range list {
		if v == want {
			return i, true
		}
	}
	return 0, false
}

func overlayRelationGroup(base, layer RelationGroupSpec) RelationGroupSpec {
	out := base
	if layer.ID != "" {
		out.ID = layer.ID
	}
	if layer.Field != "" {
		out.Field = layer.Field
	}
	if layer.Label != "" {
		out.Label = layer.Label
	}
	if layer.LabelKey != "" {
		out.LabelKey = layer.LabelKey
	}
	if layer.Target != "" {
		out.Target = layer.Target
	}
	if layer.Query != "" {
		out.Query = layer.Query
	}
	if layer.Domain != nil {
		out.Domain = layer.Domain
	}
	if layer.ParentLink != "" {
		out.ParentLink = layer.ParentLink
	}
	if layer.LabelField != "" {
		out.LabelField = layer.LabelField
	}
	if layer.ItemForm != "" {
		out.ItemForm = layer.ItemForm
	}
	if layer.ItemList != "" {
		out.ItemList = layer.ItemList
	}
	if layer.ItemOpen != "" {
		out.ItemOpen = layer.ItemOpen
	}
	if layer.OpenMode != "" {
		out.OpenMode = layer.OpenMode
	}
	if layer.Depth > 0 {
		out.Depth = layer.Depth
	}
	if layer.Levels > 0 {
		out.Levels = layer.Levels
	}
	if layer.DefaultOpen {
		out.DefaultOpen = true
	}
	return out
}
