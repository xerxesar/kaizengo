package appspec

import (
	"fmt"
	"regexp"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
)

// ViewFormItemKind discriminates entries in a form group fields list.
type ViewFormItemKind int

const (
	FormItemField ViewFormItemKind = iota
	FormItemHTML
	FormItemBox
	FormItemRow
	FormItemCol
	FormItemGroup
	FormItemNotebook
	FormItemTab
	FormItemComponent
)

// ViewFormItem is one layout slot in a form group: model field, raw HTML, or a wrapper box.
type ViewFormItem struct {
	Kind ViewFormItemKind
	ViewColumnSpec
	HTML     string
	Tag      string
	Class    string
	Columns  int
	Label      string
	LabelKey   string
	Resizable  bool
	Children   []ViewFormItem
	Component  string // local pageComponent id
	Use        string // app.componentId
}

// FormField builds a field layout item for tests and Go literals.
func FormField(field string) ViewFormItem {
	return ViewFormItem{Kind: FormItemField, ViewColumnSpec: ViewColumnSpec{Field: field}}
}

// MarshalYAML writes field, html, or html box entries for domain round-trips.
func (item ViewFormItem) MarshalYAML() (any, error) {
	switch item.Kind {
	case FormItemField:
		if strings.TrimSpace(item.Field) == "" {
			return nil, fmt.Errorf("form field item has no field")
		}
		return item.ViewColumnSpec, nil
	case FormItemHTML:
		if err := validateFormHTML(item.HTML); err != nil {
			return nil, err
		}
		return map[string]string{"html": item.HTML}, nil
	case FormItemRow:
		return marshalFormRegion("row", item.Resizable, item.Children)
	case FormItemCol:
		return marshalFormRegion("col", item.Resizable, item.Children)
	case FormItemGroup:
		if item.LabelKey == "" && item.Label == "" {
			if len(item.Children) == 1 && item.Children[0].Kind == FormItemField {
				return map[string]any{"group": item.Children}, nil
			}
			if len(item.Children) > 0 && item.Children[0].Kind == FormItemField {
				return map[string]any{"group": item.Children}, nil
			}
		}
		body := map[string]any{}
		if item.LabelKey != "" {
			body["labelKey"] = item.LabelKey
		}
		if item.Label != "" {
			body["label"] = item.Label
		}
		if len(item.Children) == 1 && item.Children[0].Kind == FormItemCol {
			body["col"] = item.Children[0].Children
		} else if len(item.Children) == 1 && item.Children[0].Kind == FormItemRow {
			body["row"] = item.Children[0].Children
		} else if len(item.Children) > 0 {
			body["col"] = item.Children
		}
		return map[string]any{"group": body}, nil
	case FormItemNotebook:
		return map[string]any{"notebook": map[string]any{"tabs": item.Children}}, nil
	case FormItemTab:
		body := map[string]any{}
		if item.LabelKey != "" {
			body["labelKey"] = item.LabelKey
		}
		if item.Label != "" {
			body["label"] = item.Label
		}
		if item.Component != "" {
			body["component"] = item.Component
		}
		if item.Use != "" {
			body["use"] = item.Use
		}
		if len(item.Children) == 1 && item.Children[0].Kind == FormItemCol {
			body["col"] = item.Children[0].Children
		} else if len(item.Children) > 0 {
			body["col"] = item.Children
		}
		return body, nil
	case FormItemComponent:
		if item.Use != "" {
			return map[string]string{"use": item.Use}, nil
		}
		return map[string]string{"component": item.Component}, nil
	case FormItemBox:
		box := map[string]any{"tag": item.Tag}
		if item.Class != "" {
			box["class"] = item.Class
		}
		if !item.Span.IsZero() {
			box["span"] = item.Span
		}
		if item.Order > 0 {
			box["order"] = item.Order
		}
		if item.Columns > 0 {
			box["columns"] = item.Columns
		}
		if len(item.Children) > 0 {
			box["children"] = item.Children
		}
		return map[string]any{"html": box}, nil
	default:
		if strings.TrimSpace(item.Field) != "" {
			return item.ViewColumnSpec, nil
		}
		return nil, fmt.Errorf("invalid form item")
	}
}

func decodeFormRegionChildren(node *yaml.Node) ([]ViewFormItem, bool, error) {
	if node == nil {
		return nil, false, fmt.Errorf("empty row/col")
	}
	if node.Kind == yaml.SequenceNode {
		var children []ViewFormItem
		if err := node.Decode(&children); err != nil {
			return nil, false, err
		}
		return children, false, nil
	}
	if node.Kind != yaml.MappingNode {
		return nil, false, fmt.Errorf("row/col must be a sequence or mapping")
	}
	var region struct {
		Resizable bool           `yaml:"resizable"`
		Items     []ViewFormItem `yaml:"items"`
	}
	if err := node.Decode(&region); err != nil {
		return nil, false, err
	}
	if len(region.Items) > 0 {
		return region.Items, region.Resizable, nil
	}
	return nil, false, fmt.Errorf("row/col mapping requires items")
}

func marshalFormRegion(key string, resizable bool, children []ViewFormItem) (any, error) {
	if resizable {
		body := map[string]any{"items": children, "resizable": true}
		return map[string]any{key: body}, nil
	}
	return map[string]any{key: children}, nil
}

// UnmarshalYAML accepts field maps, `{ html: "<br />" }`, `{ html: br }`, and `{ html: { tag, class, children } }`.
func (item *ViewFormItem) UnmarshalYAML(value *yaml.Node) error {
	if value == nil || value.Kind != yaml.MappingNode {
		return fmt.Errorf("form item must be a mapping")
	}
	var raw map[string]yaml.Node
	if err := value.Decode(&raw); err != nil {
		return err
	}
	if htmlNode, ok := raw["html"]; ok {
		return item.unmarshalHTML(htmlNode)
	}
	if rowNode, ok := raw["row"]; ok {
		children, resizable, err := decodeFormRegionChildren(&rowNode)
		if err != nil {
			return err
		}
		item.Kind = FormItemRow
		item.Resizable = resizable
		item.Children = children
		return nil
	}
	if colNode, ok := raw["col"]; ok {
		children, resizable, err := decodeFormRegionChildren(&colNode)
		if err != nil {
			return err
		}
		item.Kind = FormItemCol
		item.Resizable = resizable
		item.Children = children
		return nil
	}
	if groupNode, ok := raw["group"]; ok {
		return item.unmarshalGroup(&groupNode)
	}
	if notebookNode, ok := raw["notebook"]; ok {
		return item.unmarshalNotebook(&notebookNode)
	}
	if compNode, ok := raw["component"]; ok {
		if compNode.Kind == yaml.ScalarNode {
			item.Kind = FormItemComponent
			item.Component = strings.TrimSpace(compNode.Value)
			if item.Component == "" {
				return fmt.Errorf("component requires an id")
			}
			return nil
		}
		return fmt.Errorf("component must be a scalar id")
	}
	if useNode, ok := raw["use"]; ok {
		if useNode.Kind == yaml.ScalarNode {
			item.Kind = FormItemComponent
			item.Use = strings.TrimSpace(useNode.Value)
			if item.Use == "" {
				return fmt.Errorf("use requires app.componentId")
			}
			return nil
		}
		return fmt.Errorf("use must be a scalar")
	}
	if tag, ok := raw["tag"]; ok && tag.Kind == yaml.ScalarNode {
		return item.unmarshalBox(value)
	}
	var col ViewColumnSpec
	if err := value.Decode(&col); err != nil {
		return err
	}
	if strings.TrimSpace(col.Field) == "" {
		return fmt.Errorf("form item requires field or html")
	}
	item.Kind = FormItemField
	item.ViewColumnSpec = col
	return nil
}

func (item *ViewFormItem) unmarshalHTML(node yaml.Node) error {
	if node.Kind == yaml.ScalarNode {
		item.Kind = FormItemHTML
		item.HTML = strings.TrimSpace(node.Value)
		return nil
	}
	if node.Kind != yaml.MappingNode {
		return fmt.Errorf("html must be a string or mapping")
	}
	return item.unmarshalBox(&node)
}

func (item *ViewFormItem) unmarshalBox(node *yaml.Node) error {
	var box struct {
		Tag       string         `yaml:"tag"`
		Class     string         `yaml:"class,omitempty"`
		ClassName string         `yaml:"classname,omitempty"`
		Span      LayoutTrack    `yaml:"span,omitempty"`
		Order     int            `yaml:"order,omitempty"`
		Columns   int            `yaml:"columns,omitempty"`
		Children  []ViewFormItem `yaml:"children,omitempty"`
	}
	if err := node.Decode(&box); err != nil {
		return err
	}
	tag := strings.TrimSpace(box.Tag)
	if tag == "" {
		return fmt.Errorf("html box requires tag")
	}
	item.Kind = FormItemBox
	item.Tag = tag
	item.Class = strings.TrimSpace(box.Class)
	if item.Class == "" {
		item.Class = strings.TrimSpace(box.ClassName)
	}
	item.Span = box.Span
	item.Order = box.Order
	item.Columns = box.Columns
	item.Children = append([]ViewFormItem(nil), box.Children...)
	return nil
}

func (item *ViewFormItem) unmarshalNotebook(node *yaml.Node) error {
	item.Kind = FormItemNotebook
	type tabBlock struct {
		Label    string         `yaml:"label"`
		LabelKey string         `yaml:"labelKey"`
		Component string        `yaml:"component"`
		Use      string         `yaml:"use"`
		Col      []ViewFormItem `yaml:"col"`
	}
	var wrapper struct {
		Tabs []tabBlock `yaml:"tabs"`
	}
	if err := node.Decode(&wrapper); err != nil {
		return err
	}
	if len(wrapper.Tabs) == 0 {
		return fmt.Errorf("notebook requires tabs")
	}
	for _, tab := range wrapper.Tabs {
		t := ViewFormItem{
			Kind: FormItemTab, Label: strings.TrimSpace(tab.Label), LabelKey: strings.TrimSpace(tab.LabelKey),
			Component: strings.TrimSpace(tab.Component), Use: strings.TrimSpace(tab.Use),
		}
		if t.Component != "" && t.Use != "" {
			return fmt.Errorf("notebook tab cannot set both component and use")
		}
		if len(tab.Col) > 0 {
			t.Children = []ViewFormItem{{Kind: FormItemCol, Children: tab.Col}}
		} else if t.Component == "" && t.Use == "" {
			return fmt.Errorf("notebook tab requires component, use, or col")
		}
		item.Children = append(item.Children, t)
	}
	return nil
}

func (item *ViewFormItem) unmarshalGroup(node *yaml.Node) error {
	item.Kind = FormItemGroup
	switch node.Kind {
	case yaml.MappingNode:
		var g ViewGroupSpec
		if err := node.Decode(&g); err != nil {
			return err
		}
		item.Label = strings.TrimSpace(g.Label)
		item.LabelKey = strings.TrimSpace(g.LabelKey)
		item.Children = append([]ViewFormItem(nil), g.LayoutItems()...)
		if len(item.Children) == 0 {
			return fmt.Errorf("group requires col, fields, or layout children")
		}
		return nil
	case yaml.SequenceNode:
		var gs []ViewGroupSpec
		if err := node.Decode(&gs); err != nil {
			return err
		}
		if len(gs) == 1 {
			g := gs[0]
			section := strings.TrimSpace(g.LabelKey) != "" || strings.TrimSpace(g.Label) != "" || len(g.LayoutItems()) > 0
			if section {
				item.Label = strings.TrimSpace(g.Label)
				item.LabelKey = strings.TrimSpace(g.LabelKey)
				item.Children = append([]ViewFormItem(nil), g.LayoutItems()...)
				return nil
			}
		}
		var children []ViewFormItem
		if err := node.Decode(&children); err != nil {
			return err
		}
		if len(children) == 0 {
			return fmt.Errorf("group requires col, fields, or layout children")
		}
		item.Children = children
		return nil
	default:
		return fmt.Errorf("group must be a mapping or sequence")
	}
}

var (
	formHTMLBreakRe = regexp.MustCompile(`(?i)^(<br\s*/?>|br)$`)
	formClassRe     = regexp.MustCompile(`^[\w\-.:/\[\]% ]{0,120}$`)
	formBoxTagRe    = regexp.MustCompile(`(?i)^(div|span|section)$`)
)

func validateFormGroupFields(view string, items []ViewFormItem, fields map[string]struct{}, seen map[string]struct{}) error {
	for _, item := range items {
		switch item.Kind {
		case FormItemField:
			if _, ok := fields[item.Field]; !ok {
				return fmt.Errorf("view %q references unknown field %q", view, item.Field)
			}
			if err := item.Span.Validate(); err != nil {
				return fmt.Errorf("view %q field %q has invalid span", view, item.Field)
			}
			switch item.Align {
			case "", "left", "center", "right":
			default:
				return fmt.Errorf("view %q field %q has invalid align %q", view, item.Field, item.Align)
			}
			if _, dup := seen[item.Field]; dup {
				return fmt.Errorf("view %q duplicate field %q in form layout", view, item.Field)
			}
			seen[item.Field] = struct{}{}
		case FormItemHTML:
			if err := validateFormHTML(item.HTML); err != nil {
				return fmt.Errorf("view %q: %w", view, err)
			}
		case FormItemNotebook, FormItemTab, FormItemComponent:
			if item.Kind == FormItemComponent {
				if item.Component == "" && item.Use == "" {
					return fmt.Errorf("view %q component item is empty", view)
				}
				continue
			}
			if len(item.Children) == 0 && item.Kind != FormItemTab {
				return fmt.Errorf("view %q notebook requires tabs", view)
			}
			if err := validateFormGroupFields(view, item.Children, fields, seen); err != nil {
				return err
			}
		case FormItemRow, FormItemCol, FormItemGroup:
			if err := item.Span.Validate(); err != nil {
				return fmt.Errorf("view %q layout node has invalid span", view)
			}
			if len(item.Children) == 0 {
				return fmt.Errorf("view %q %s requires children", view, formItemSortKey(item))
			}
			if err := validateFormGroupFields(view, item.Children, fields, seen); err != nil {
				return err
			}
		case FormItemBox:
			if !formBoxTagRe.MatchString(strings.TrimSpace(item.Tag)) {
				return fmt.Errorf("view %q html box has unsupported tag %q", view, item.Tag)
			}
			if item.Class != "" && !formClassRe.MatchString(item.Class) {
				return fmt.Errorf("view %q html box has invalid class", view)
			}
			if err := item.Span.Validate(); err != nil {
				return fmt.Errorf("view %q html box has invalid span", view)
			}
			if item.Columns < 0 {
				return fmt.Errorf("view %q html box has invalid columns", view)
			}
			if len(item.Children) == 0 {
				return fmt.Errorf("view %q html box %q requires children", view, item.Tag)
			}
			if err := validateFormGroupFields(view, item.Children, fields, seen); err != nil {
				return err
			}
		default:
			return fmt.Errorf("view %q has invalid form item", view)
		}
	}
	return nil
}

func validateFormHTML(html string) error {
	raw := strings.TrimSpace(html)
	if raw == "" {
		return fmt.Errorf("empty html fragment")
	}
	if formHTMLBreakRe.MatchString(raw) {
		return nil
	}
	return fmt.Errorf("unsupported html fragment %q (use br or a box with tag/class)", raw)
}

// FlattenFormFieldSpecs returns model field columns declared in a form layout tree.
func FlattenFormFieldSpecs(items []ViewFormItem) []ViewColumnSpec {
	var out []ViewColumnSpec
	var walk func([]ViewFormItem)
	walk = func(list []ViewFormItem) {
		for _, item := range list {
			switch item.Kind {
			case FormItemField:
				out = append(out, item.ViewColumnSpec)
			case FormItemBox, FormItemRow, FormItemCol, FormItemGroup, FormItemNotebook, FormItemTab:
				walk(item.Children)
			}
		}
	}
	walk(items)
	return out
}

// SortFormItems orders layout nodes by order then stable key at every tree level.
func SortFormItems(items []ViewFormItem) {
	sort.SliceStable(items, func(i, j int) bool { return formItemLess(items[i], items[j]) })
	for i := range items {
		switch items[i].Kind {
		case FormItemBox, FormItemRow, FormItemCol, FormItemGroup, FormItemNotebook, FormItemTab:
			if len(items[i].Children) > 0 {
				SortFormItems(items[i].Children)
			}
		}
	}
}

func formItemLess(a, b ViewFormItem) bool {
	if a.Order != b.Order {
		return a.Order < b.Order
	}
	if a.Order == 0 {
		return false
	}
	return formItemSortKey(a) < formItemSortKey(b)
}

func formItemSortKey(item ViewFormItem) string {
	switch item.Kind {
	case FormItemField:
		return item.Field
	case FormItemHTML:
		return "html:" + item.HTML
	case FormItemBox:
		return "box:" + item.Tag
	case FormItemRow:
		return "row"
	case FormItemCol:
		return "col"
	case FormItemGroup:
		if item.LabelKey != "" {
			return "group:" + item.LabelKey
		}
		return "group"
	case FormItemNotebook:
		return "notebook"
	case FormItemTab:
		return "tab:" + item.LabelKey + item.Label
	case FormItemComponent:
		if item.Use != "" {
			return "use:" + item.Use
		}
		return "component:" + item.Component
	default:
		return "?"
	}
}

// NotebookComponentIDs returns pageComponent ids referenced from notebook tabs in a form layout.
func NotebookComponentIDs(formView FormViewLayout) []string {
	if len(formView) == 0 {
		return nil
	}
	_, root := formView.RootItems()
	var out []string
	seen := map[string]struct{}{}
	var walk func([]ViewFormItem)
	walk = func(items []ViewFormItem) {
		for _, item := range items {
			switch item.Kind {
			case FormItemNotebook:
				for _, tab := range item.Children {
					if tab.Kind != FormItemTab {
						continue
					}
					id := strings.TrimSpace(tab.Component)
					if id == "" {
						continue
					}
					if _, ok := seen[id]; ok {
						continue
					}
					seen[id] = struct{}{}
					out = append(out, id)
				}
			}
			if len(item.Children) > 0 {
				walk(item.Children)
			}
		}
	}
	walk(root)
	return out
}