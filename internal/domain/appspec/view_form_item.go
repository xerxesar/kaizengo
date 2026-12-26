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
	HTML      string
	Tag       string
	Class     string
	Columns   int
	Label     string
	LabelKey  string
	FullWidth bool
	Resizable bool
	Children  []ViewFormItem
	Component string // local pageComponent id
	Use       string // app.componentId
}

// FormField builds a field layout item for tests and Go literals.
func FormField(field string) ViewFormItem {
	return ViewFormItem{Kind: FormItemField, ViewColumnSpec: ViewColumnSpec{Field: field}}
}

// MarshalYAML writes field, html, or html box entries for domain round-trips.
func (item ViewFormItem) MarshalYAML() (any, error) {
	switch item.Kind {
	case FormItemField:
		return marshalFormField(item)
	case FormItemHTML:
		if err := validateFormHTML(item.HTML); err != nil {
			return nil, err
		}
		body := map[string]any{"html": item.HTML}
		addFormLayoutAttrs(body, item)
		return body, nil
	case FormItemRow:
		return marshalFormRegion("row", item.Resizable, item.Children, item)
	case FormItemCol:
		return marshalFormRegion("col", item.Resizable, item.Children, item)
	case FormItemGroup:
		if !item.FullWidth && item.LabelKey == "" && item.Label == "" &&
			item.Span.IsZero() && item.Class == "" && item.Order == 0 {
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
		if item.FullWidth {
			body["fullWidth"] = true
		}
		addFormLayoutAttrs(body, item)
		if len(item.Children) == 1 && item.Children[0].Kind == FormItemCol {
			body["col"] = item.Children[0].Children
		} else if len(item.Children) == 1 && item.Children[0].Kind == FormItemRow {
			body["row"] = item.Children[0].Children
		} else if len(item.Children) > 0 {
			body["col"] = item.Children
		}
		return map[string]any{"group": body}, nil
	case FormItemNotebook:
		notebook := map[string]any{"tabs": item.Children}
		addFormLayoutAttrs(notebook, item)
		return map[string]any{"notebook": notebook}, nil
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
		addFormLayoutAttrs(body, item)
		if len(item.Children) == 1 && item.Children[0].Kind == FormItemCol {
			body["col"] = item.Children[0].Children
		} else if len(item.Children) > 0 {
			body["col"] = item.Children
		}
		return body, nil
	case FormItemComponent:
		body := map[string]any{}
		if item.Use != "" {
			body["use"] = item.Use
		} else {
			body["component"] = item.Component
		}
		addFormLayoutAttrs(body, item)
		return body, nil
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
			return marshalFormField(item)
		}
		return nil, fmt.Errorf("invalid form item")
	}
}

func marshalFormField(item ViewFormItem) (any, error) {
	if strings.TrimSpace(item.Field) == "" {
		return nil, fmt.Errorf("form field item has no field")
	}
	body := map[string]any{"field": item.Field}
	if item.Width != "" {
		body["width"] = item.Width
	}
	if item.MinWidth != "" {
		body["minWidth"] = item.MinWidth
	}
	if item.MaxWidth != "" {
		body["maxWidth"] = item.MaxWidth
	}
	if item.Align != "" {
		body["align"] = item.Align
	}
	if item.Widget != "" {
		body["widget"] = item.Widget
	}
	if item.Autocomplete {
		body["autocomplete"] = true
	}
	if item.CandidateMode != "" {
		body["candidateMode"] = item.CandidateMode
	}
	if len(item.AutoCompleteFields) > 0 {
		body["autoCompleteFields"] = append([]string(nil), item.AutoCompleteFields...)
	}
	if !item.Span.IsZero() {
		body["span"] = item.Span
	}
	if item.Order != 0 {
		body["order"] = item.Order
	}
	if item.Hidden {
		body["hidden"] = true
	}
	if item.Class != "" {
		body["class"] = item.Class
	}
	return body, nil
}

func addFormLayoutAttrs(body map[string]any, item ViewFormItem) {
	if !item.Span.IsZero() {
		body["span"] = item.Span
	}
	if item.Order != 0 {
		body["order"] = item.Order
	}
	if item.Class != "" {
		body["class"] = item.Class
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

func marshalFormRegion(key string, resizable bool, children []ViewFormItem, item ViewFormItem) (any, error) {
	if resizable {
		body := map[string]any{"items": children, "resizable": true}
		out := map[string]any{key: body}
		addFormLayoutAttrs(out, item)
		return out, nil
	}
	out := map[string]any{key: children}
	addFormLayoutAttrs(out, item)
	return out, nil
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
	var derivErr error
	switch {
	case rawHasKey(raw, "html"):
		htmlNode := raw["html"]
		derivErr = item.unmarshalHTML(htmlNode)
	case rawHasKey(raw, "row"):
		rowNode := raw["row"]
		children, resizable, err := decodeFormRegionChildren(&rowNode)
		if err != nil {
			return err
		}
		item.Kind = FormItemRow
		item.Resizable = resizable
		item.Children = children
		if rowNode.Kind == yaml.MappingNode {
			var region map[string]yaml.Node
			if err := rowNode.Decode(&region); err != nil {
				return err
			}
			if err := applyFormItemBoxProps(region, item); err != nil {
				return err
			}
		}
	case rawHasKey(raw, "col"):
		colNode := raw["col"]
		children, resizable, err := decodeFormRegionChildren(&colNode)
		if err != nil {
			return err
		}
		item.Kind = FormItemCol
		item.Resizable = resizable
		item.Children = children
		if colNode.Kind == yaml.MappingNode {
			var region map[string]yaml.Node
			if err := colNode.Decode(&region); err != nil {
				return err
			}
			if err := applyFormItemBoxProps(region, item); err != nil {
				return err
			}
		}
	case rawHasKey(raw, "group"):
		groupNode := raw["group"]
		derivErr = item.unmarshalGroup(&groupNode)
	case rawHasKey(raw, "notebook"):
		notebookNode := raw["notebook"]
		derivErr = item.unmarshalNotebook(&notebookNode)
	case rawHasKey(raw, "component"):
		compNode := raw["component"]
		if compNode.Kind == yaml.ScalarNode {
			item.Kind = FormItemComponent
			item.Component = strings.TrimSpace(compNode.Value)
			if item.Component == "" {
				return fmt.Errorf("component requires an id")
			}
		} else {
			return fmt.Errorf("component must be a scalar id")
		}
	case rawHasKey(raw, "use"):
		useNode := raw["use"]
		if useNode.Kind == yaml.ScalarNode {
			item.Kind = FormItemComponent
			item.Use = strings.TrimSpace(useNode.Value)
			if item.Use == "" {
				return fmt.Errorf("use requires app.componentId")
			}
		} else {
			return fmt.Errorf("use must be a scalar")
		}
	case rawHasKey(raw, "tag"):
		tagNode := raw["tag"]
		if tagNode.Kind == yaml.ScalarNode {
			derivErr = item.unmarshalBox(value)
		} else {
			return fmt.Errorf("html box requires tag")
		}
	default:
		var col ViewColumnSpec
		if err := value.Decode(&col); err != nil {
			return err
		}
		if strings.TrimSpace(col.Field) == "" {
			return fmt.Errorf("form item requires field or html")
		}
		item.Kind = FormItemField
		item.ViewColumnSpec = col
	}
	if derivErr != nil {
		return derivErr
	}
	return applyFormItemBoxProps(raw, item)
}

func rawHasKey(raw map[string]yaml.Node, key string) bool {
	_, ok := raw[key]
	return ok
}

func applyFormItemBoxProps(raw map[string]yaml.Node, item *ViewFormItem) error {
	if node, ok := raw["span"]; ok {
		var span LayoutTrack
		if err := node.Decode(&span); err != nil {
			return err
		}
		item.Span = span
	}
	if node, ok := raw["class"]; ok {
		var class string
		if err := node.Decode(&class); err != nil {
			return err
		}
		item.Class = strings.TrimSpace(class)
	} else if node, ok := raw["className"]; ok {
		var class string
		if err := node.Decode(&class); err != nil {
			return err
		}
		item.Class = strings.TrimSpace(class)
	}
	if node, ok := raw["order"]; ok {
		var order int
		if err := node.Decode(&order); err != nil {
			return err
		}
		item.Order = order
	}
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
	var raw map[string]yaml.Node
	if err := node.Decode(&raw); err == nil {
		if err := applyFormItemBoxProps(raw, item); err != nil {
			return err
		}
	}
	return nil
}

func (item *ViewFormItem) unmarshalNotebook(node *yaml.Node) error {
	item.Kind = FormItemNotebook
	type tabBlock struct {
		Label     string         `yaml:"label"`
		LabelKey  string         `yaml:"labelKey"`
		Component string         `yaml:"component"`
		Use       string         `yaml:"use"`
		Span      LayoutTrack    `yaml:"span,omitempty"`
		Class     string         `yaml:"class,omitempty"`
		Order     int            `yaml:"order,omitempty"`
		Col       []ViewFormItem `yaml:"col"`
	}
	var wrapper struct {
		Tabs []tabBlock `yaml:"tabs"`
	}
	if err := node.Decode(&wrapper); err != nil {
		return err
	}
	var raw map[string]yaml.Node
	if err := node.Decode(&raw); err == nil {
		if err := applyFormItemBoxProps(raw, item); err != nil {
			return err
		}
	}
	if len(wrapper.Tabs) == 0 {
		return fmt.Errorf("notebook requires tabs")
	}
	for _, tab := range wrapper.Tabs {
		t := ViewFormItem{
			Kind: FormItemTab, Label: strings.TrimSpace(tab.Label), LabelKey: strings.TrimSpace(tab.LabelKey),
			Component: strings.TrimSpace(tab.Component), Use: strings.TrimSpace(tab.Use),
			Class: strings.TrimSpace(tab.Class),
		}
		t.Span = tab.Span
		t.Order = tab.Order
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
		item.FullWidth = g.IsFullWidth()
		item.Children = append([]ViewFormItem(nil), g.LayoutItems()...)
		var raw map[string]yaml.Node
		if err := node.Decode(&raw); err == nil {
			if err := applyFormItemBoxProps(raw, item); err != nil {
				return err
			}
		}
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
				item.FullWidth = g.IsFullWidth()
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
	formBoxTagRe    = regexp.MustCompile(`(?i)^(div|span|section)$`)
)

func validateFormItemLayout(item ViewFormItem) error {
	if err := item.Span.Validate(); err != nil {
		return err
	}
	if item.Class != "" && !validFormItemClass(item.Class) {
		return fmt.Errorf("invalid class")
	}
	if err := validateCandidateMode(item.CandidateMode); err != nil {
		return err
	}
	return nil
}

func validFormItemClass(class string) bool {
	if len(class) > 500 {
		return false
	}
	for _, r := range class {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
}

func validateFormGroupFields(view string, items []ViewFormItem, fields map[string]struct{}, seen map[string]struct{}) error {
	for _, item := range items {
		if err := validateFormItemLayout(item); err != nil {
			return fmt.Errorf("view %q: %w", view, err)
		}
		switch item.Kind {
		case FormItemField:
			if _, ok := fields[item.Field]; !ok {
				return fmt.Errorf("view %q references unknown field %q", view, item.Field)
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
	addID := func(raw string) {
		id := strings.TrimSpace(raw)
		if id == "" {
			return
		}
		if _, ok := seen[id]; ok {
			return
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	walk = func(items []ViewFormItem) {
		for _, item := range items {
			switch item.Kind {
			case FormItemNotebook:
				for _, tab := range item.Children {
					if tab.Kind == FormItemTab {
						addID(tab.Component)
					}
				}
			case FormItemComponent:
				addID(item.Component)
			}
			if len(item.Children) > 0 {
				walk(item.Children)
			}
		}
	}
	walk(root)
	return out
}
