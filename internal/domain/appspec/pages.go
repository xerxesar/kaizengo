package appspec

import (
	"fmt"
	"path/filepath"
	"strings"
	"unicode"

	"gopkg.in/yaml.v3"
)

// PageSpec is a menu-mountable screen (yaml `pages`).
type PageSpec struct {
	Name   string         `yaml:"name"`
	Path   string         `yaml:"path,omitempty"`
	Type   string         `yaml:"type,omitempty"`
	Layout ViewLayoutSpec `yaml:"-"`
}

// PageComponentSpec is a reusable collection or form widget (yaml `pageComponents`).
type PageComponentSpec ViewComponentSpec

func (c PageComponentSpec) MarshalYAML() (any, error) {
	return c.asComponent().MarshalYAML()
}

func (c PageComponentSpec) asComponent() ViewComponentSpec {
	return ViewComponentSpec(c)
}

// EffectiveColumns returns list columns from view layout or legacy columns.
func (c ViewComponentSpec) EffectiveColumns() []ViewColumnSpec {
	if len(c.Columns) > 0 {
		return c.Columns
	}
	if len(c.FormView) > 0 {
		return FlattenFormFieldSpecs(c.FormView)
	}
	return nil
}

func (v ViewSpec) EffectiveColumns() []ViewColumnSpec {
	if len(v.Columns) > 0 {
		return v.Columns
	}
	if len(v.FormView) > 0 {
		return FlattenFormFieldSpecs(v.FormView)
	}
	return nil
}

func (c ViewComponentSpec) MarshalYAML() (any, error) {
	type core ViewComponentSpec
	co := core(c)
	co.Columns = nil
	out, err := yaml.Marshal(co)
	if err != nil {
		return nil, err
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(out, &doc); err != nil {
		return nil, err
	}
	root := doc.Content[0]
	if len(c.Columns) > 0 && len(c.FormView) == 0 {
		cols := columnsToFormView(c.Columns)
		body, err := cols.MarshalYAML()
		if err != nil {
			return nil, err
		}
		appendMapEntry(root, "view", body)
	}
	return root, nil
}

func (p *PageSpec) UnmarshalYAML(node *yaml.Node) error {
	if node == nil || node.Kind != yaml.MappingNode {
		return fmt.Errorf("page must be a mapping")
	}
	stripped, err := omitYAMLKeys(node, "view", "layout")
	if err != nil {
		return err
	}
	type pageCore PageSpec
	var core pageCore
	if err := stripped.Decode(&core); err != nil {
		return err
	}
	*p = PageSpec(core)
	p.Layout = ViewLayoutSpec{}
	if layoutNode := yamlMapValue(node, "layout"); layoutNode != nil {
		var legacy ViewLayoutSpec
		if err := layoutNode.Decode(&legacy); err != nil {
			return fmt.Errorf("layout: %w", err)
		}
		p.Layout = legacy
	}
	if viewNode := yamlMapValue(node, "view"); viewNode != nil {
		layout, err := parseScreenViewLayout(viewNode)
		if err != nil {
			return fmt.Errorf("view: %w", err)
		}
		p.Layout = layout
	}
	return nil
}

func (p PageSpec) MarshalYAML() (any, error) {
	type pageCore PageSpec
	core := pageCore(p)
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
	if !p.Layout.IsZero() {
		body, err := marshalScreenViewLayout(p.Layout)
		if err != nil {
			return nil, err
		}
		appendMapEntry(root, "view", body)
	}
	return root, nil
}

func columnsToFormView(cols []ViewColumnSpec) FormViewLayout {
	items := make([]ViewFormItem, 0, len(cols))
	for _, c := range cols {
		item := FormField(c.Field)
		item.Width = c.Width
		item.Align = c.Align
		item.Widget = c.Widget
		item.Autocomplete = c.Autocomplete
		item.CandidateMode = c.CandidateMode
		item.AutoCompleteFields = append([]string(nil), c.AutoCompleteFields...)
		item.Span = c.Span
		item.Order = c.Order
		item.Hidden = c.Hidden
		items = append(items, item)
	}
	return FormViewLayout{{Kind: FormItemCol, Children: items}}
}

func defaultPageComponentID(pageName string) string {
	var b strings.Builder
	for i, r := range pageName {
		if unicode.IsUpper(r) {
			if i > 0 {
				b.WriteByte('_')
			}
			b.WriteRune(unicode.ToLower(r))
			continue
		}
		if i == 0 {
			b.WriteRune(unicode.ToLower(r))
			continue
		}
		b.WriteRune(r)
	}
	id := b.String()
	if nameRe.MatchString(id) {
		return id
	}
	return "main"
}

func hoistPageComponents(components *[]PageComponentSpec, add []ViewComponentSpec) error {
	seen := map[string]struct{}{}
	for _, c := range *components {
		seen[c.ID] = struct{}{}
	}
	for _, c := range add {
		if !nameRe.MatchString(c.ID) {
			return fmt.Errorf("pageComponent %q has an invalid id", c.ID)
		}
		normalized := normalizeComponentView(c)
		if _, ok := seen[normalized.ID]; ok {
			continue
		}
		*components = append(*components, PageComponentSpec(normalized))
		seen[normalized.ID] = struct{}{}
	}
	return nil
}

func normalizeComponentView(c ViewComponentSpec) ViewComponentSpec {
	if len(c.FormView) == 0 && len(c.Columns) > 0 {
		c.FormView = columnsToFormView(c.Columns)
		c.Columns = nil
	}
	return c
}

// normalizeLegacyViews disambiguates component ids shared by legacy `views:`
// entries (e.g. every screen using component id "list"). The first page keeps
// the original id; later collisions get a page-scoped id and the page's layout
// and itemForm references are rewritten to match.
func normalizeLegacyViews(views []ViewSpec) []ViewSpec {
	used := map[string]struct{}{}
	out := make([]ViewSpec, len(views))
	for i, v := range views {
		nv := v
		if len(v.Components) > 0 {
			renames := map[string]string{}
			comps := make([]ViewComponentSpec, len(v.Components))
			for j, c := range v.Components {
				normalized := normalizeComponentView(c)
				id := strings.TrimSpace(normalized.ID)
				if id != "" {
					if _, exists := used[id]; exists {
						newID := uniqueLegacyComponentID(v.Name, id, used)
						renames[id] = newID
						normalized.ID = newID
					}
				}
				comps[j] = normalized
			}
			for j := range comps {
				if next, ok := renames[strings.TrimSpace(comps[j].ItemForm)]; ok {
					comps[j].ItemForm = next
				}
			}
			for _, c := range comps {
				if id := strings.TrimSpace(c.ID); id != "" {
					used[id] = struct{}{}
				}
			}
			nv.Components = comps
			nv.Layout = rewriteLayoutComponentRefs(v.ResolvedLayout(), renames)
		}
		out[i] = nv
	}
	return out
}

func uniqueLegacyComponentID(pageName, oldID string, used map[string]struct{}) string {
	candidate := defaultPageComponentID(pageName) + "_" + oldID
	if !nameRe.MatchString(candidate) {
		candidate = "component_" + strings.ToLower(oldID)
	}
	if _, exists := used[candidate]; !exists {
		return candidate
	}
	for n := 2; ; n++ {
		next := fmt.Sprintf("%s_%d", candidate, n)
		if _, exists := used[next]; !exists {
			return next
		}
	}
}

func rewriteLayoutComponentRefs(node ViewLayoutSpec, renames map[string]string) ViewLayoutSpec {
	out := node
	if len(renames) == 0 {
		return out
	}
	if ref := strings.TrimSpace(out.Component); ref != "" {
		if next, ok := renames[ref]; ok {
			out.Component = next
		}
	}
	if len(node.Items) > 0 {
		out.Items = make([]ViewLayoutSpec, len(node.Items))
		for i, child := range node.Items {
			out.Items[i] = rewriteLayoutComponentRefs(child, renames)
		}
	}
	return out
}

func legacyViewToPage(v ViewSpec) (PageSpec, []PageComponentSpec, error) {
	if path := strings.TrimSpace(v.Path); path != "" && !v.HasLayout() && len(v.Components) == 0 {
		return PageSpec{Name: v.Name, Path: path, Type: v.Type}, nil, nil
	}
	if len(v.Components) > 0 {
		layout := v.ResolvedLayout()
		if layout.IsZero() && len(v.Components) == 1 {
			layout = ViewLayoutSpec{Direction: "column", Component: v.Components[0].ID}
		}
		var pcs []PageComponentSpec
		for _, c := range v.Components {
			pcs = append(pcs, PageComponentSpec(normalizeComponentView(c)))
		}
		return PageSpec{Name: v.Name, Path: v.Path, Type: v.Type, Layout: layout}, pcs, nil
	}
	if !v.HasLayout() {
		return PageSpec{Name: v.Name, Path: v.Path, Type: v.Type}, nil, nil
	}
	id := defaultPageComponentID(v.Name)
	pc := ViewComponentSpec{
		ID: id, Kind: v.Kind, Model: v.Model, Label: v.Label, LabelKey: v.LabelKey,
		DefaultView: v.DefaultView, Views: v.Views, GroupBy: v.GroupBy,
		Filters: v.Filters, ItemClick: v.ItemClick, ItemForm: v.ItemForm, ItemOpen: v.ItemOpen,
		Actions:  append([]ViewActionSpec(nil), v.Actions...),
		FormView: v.FormView,
		Columns:  v.Columns,
		Map:      v.Map,
		Calendar: v.Calendar,
		Overview: v.Overview,
	}
	pc = normalizeComponentView(pc)
	layout := v.ResolvedLayout()
	if layout.Component == "" && len(layout.Items) == 0 {
		layout.Direction = "column"
		layout.Component = id
	}
	return PageSpec{Name: v.Name, Path: v.Path, Type: v.Type, Layout: layout},
		[]PageComponentSpec{PageComponentSpec(pc)}, nil
}

func expandPageToView(page PageSpec, byID map[string]ViewComponentSpec) (ViewSpec, error) {
	seen := map[string]struct{}{}
	var comps []ViewComponentSpec
	addID := func(id string) error {
		id = strings.TrimSpace(id)
		if id == "" {
			return nil
		}
		if _, ok := seen[id]; ok {
			return nil
		}
		c, ok := byID[id]
		if !ok {
			return fmt.Errorf("page %q references unknown pageComponent %q", page.Name, id)
		}
		comps = append(comps, c)
		seen[id] = struct{}{}
		return nil
	}
	for _, id := range componentIDsInLayout(page.Layout) {
		if err := addID(id); err != nil {
			return ViewSpec{}, err
		}
	}
	for i := 0; i < len(comps); i++ {
		ref := strings.TrimSpace(comps[i].ItemForm)
		if ref == "" || ref == page.Name {
			continue
		}
		if _, ok := byID[ref]; ok {
			if err := addID(ref); err != nil {
				return ViewSpec{}, err
			}
		}
	}
	for i := 0; i < len(comps); i++ {
		if comps[i].Kind != "form" || len(comps[i].FormView) == 0 {
			continue
		}
		for _, id := range NotebookComponentIDs(comps[i].FormView) {
			c, ok := byID[id]
			if !ok {
				return ViewSpec{}, fmt.Errorf("page %q references unknown pageComponent %q", page.Name, id)
			}
			if strings.TrimSpace(c.Use) != "" {
				continue // borrows a catalog view from another app at render time
			}
			if err := addID(id); err != nil {
				return ViewSpec{}, err
			}
		}
	}
	return ViewSpec{
		Name: page.Name, Path: page.Path, Type: page.Type,
		Layout: page.Layout, Components: comps,
	}, nil
}

func componentIDsInLayout(layout ViewLayoutSpec) []string {
	var out []string
	var walk func(ViewLayoutSpec)
	walk = func(n ViewLayoutSpec) {
		if id := strings.TrimSpace(n.Component); id != "" {
			out = append(out, id)
		}
		for _, child := range n.Items {
			walk(child)
		}
	}
	walk(layout)
	return out
}

func materializeViews(pages []PageSpec, components []PageComponentSpec) ([]ViewSpec, error) {
	byID := map[string]ViewComponentSpec{}
	for _, c := range components {
		normalized := normalizeComponentView(c.asComponent())
		if _, ok := byID[c.ID]; ok {
			return nil, fmt.Errorf("duplicate pageComponent %q", c.ID)
		}
		byID[c.ID] = normalized
	}
	var out []ViewSpec
	for _, p := range pages {
		vs, err := expandPageToView(p, byID)
		if err != nil {
			return nil, err
		}
		out = append(out, vs)
	}
	return out, nil
}

func declaredPages(pages []PageSpec) []PageSpec {
	var out []PageSpec
	for _, p := range pages {
		if strings.TrimSpace(p.Path) != "" || !p.Layout.IsZero() {
			out = append(out, p)
		}
	}
	return out
}

func mergePages(appRoot string, pages []PageSpec, legacy []ViewSpec, discovered []PageSpec) ([]PageSpec, error) {
	byName := map[string]PageSpec{}
	var order []string
	add := func(p PageSpec) error {
		if path := strings.TrimSpace(p.Path); path != "" && appRoot != "" {
			abs, err := resolveViewFile(appRoot, path)
			if err != nil {
				return fmt.Errorf("page %q: %w", p.Name, err)
			}
			rel, err := filepath.Rel(appRoot, abs)
			if err != nil {
				rel = path
			}
			p.Path = filepath.ToSlash(rel)
			p.Type = "page"
		}
		if _, ok := byName[p.Name]; ok {
			return fmt.Errorf("duplicate page %q", p.Name)
		}
		byName[p.Name] = p
		order = append(order, p.Name)
		return nil
	}
	for _, p := range pages {
		if err := add(p); err != nil {
			return nil, err
		}
	}
	for _, v := range legacy {
		p, _, err := legacyViewToPage(v)
		if err != nil {
			return nil, err
		}
		if _, ok := byName[p.Name]; ok {
			continue
		}
		if err := add(p); err != nil {
			return nil, err
		}
	}
	for _, p := range discovered {
		if _, ok := byName[p.Name]; ok {
			continue
		}
		if err := add(p); err != nil {
			return nil, err
		}
	}
	out := make([]PageSpec, 0, len(order))
	for _, name := range order {
		out = append(out, byName[name])
	}
	return out, nil
}

func discoverPageSpecs(appRoot string) ([]PageSpec, error) {
	views, err := discoverPages(appRoot)
	if err != nil {
		return nil, err
	}
	out := make([]PageSpec, 0, len(views))
	for _, v := range views {
		out = append(out, PageSpec{Name: v.Name, Path: v.Path, Type: v.Type})
	}
	return out, nil
}

// NormalizeAuthoring ensures pages and pageComponents are populated and Views are materialized.
func NormalizeAuthoring(s AppSpec) (AppSpec, error) {
	if len(s.Pages) > 0 {
		views, err := materializeViews(s.Pages, s.PageComponents)
		if err != nil {
			return AppSpec{}, err
		}
		s.Views = views
		return s, nil
	}
	if len(s.Views) == 0 {
		return s, nil
	}
	views := normalizeLegacyViews(s.Views)
	var pages []PageSpec
	var components []PageComponentSpec
	for _, v := range views {
		p, pcs, err := legacyViewToPage(v)
		if err != nil {
			return AppSpec{}, err
		}
		pages = append(pages, p)
		var add []ViewComponentSpec
		for _, pc := range pcs {
			add = append(add, ViewComponentSpec(pc))
		}
		if err := hoistPageComponents(&components, add); err != nil {
			return AppSpec{}, err
		}
	}
	s.Pages = pages
	s.PageComponents = components
	views, err := materializeViews(s.Pages, s.PageComponents)
	if err != nil {
		return AppSpec{}, err
	}
	s.Views = views
	return s, nil
}

func ingestLegacyViews(legacy []ViewSpec, components *[]PageComponentSpec) error {
	for _, v := range legacy {
		_, pcs, err := legacyViewToPage(v)
		if err != nil {
			return err
		}
		var add []ViewComponentSpec
		for _, pc := range pcs {
			add = append(add, ViewComponentSpec(pc))
		}
		if err := hoistPageComponents(components, add); err != nil {
			return err
		}
	}
	return nil
}
