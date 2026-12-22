package engine

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

// appendDeclaredViews adds spec layouts as list/form views.
// A view whose name matches the generated view replaces that view; any other
// name is added beside it. A compiled page stays mounted by the SPA registry.
// Each components[] entry is published as "{page}.{id}" for SpecScreen.
func appendDeclaredViews(spec appspec.AppSpec, out []views.View) []views.View {
	if expanded, err := appspec.ResolvePageComponentUses(spec, "apps"); err == nil {
		spec = expanded
	}
	for _, sc := range spec.Views {
		if len(sc.Components) > 0 {
			out = publishScreen(out, sc)
		}
		if sc.HasLayout() {
			out = publishLayout(spec, out, sc)
		}
		for _, c := range sc.Components {
			out = publishLayout(spec, out, c.Layout(sc.Name))
		}
	}
	return out
}

func publishScreen(out []views.View, sc appspec.ViewSpec) []views.View {
	ids := make([]string, len(sc.Components))
	for i, c := range sc.Components {
		ids[i] = c.ID
	}
	tree := layoutNode(sc.ResolvedLayout())
	next := views.View{Name: sc.Name, Kind: views.ScreenView, Layout: &tree, Components: ids}
	for i := range out {
		if out[i].Name == sc.Name {
			out[i] = next
			return out
		}
	}
	return append(out, next)
}

func layoutNode(n appspec.ViewLayoutSpec) views.LayoutNode {
	out := views.LayoutNode{
		Direction: n.Direction, Component: n.Component, Size: n.Size, Span: n.Span, Resizable: n.Resizable,
	}
	for _, child := range n.Items {
		out.Items = append(out.Items, layoutNode(child))
	}
	return out
}

func publishLayout(spec appspec.AppSpec, out []views.View, sc appspec.ViewSpec) []views.View {
	m, ok := modelByName(spec, sc.Model)
	if !ok {
		return out
	}
	var next views.View
	if sc.Kind == "relations" {
		next = publishRelationsView(spec, sc, m)
	} else {
		var base views.View
		if sc.Kind == "form" {
			base = buildFormView(spec, m)
		} else {
			base = buildListView(spec, m)
		}
		next = overlayView(spec, base, sc, m)
	}
	for i := range out {
		if out[i].Name == sc.Name && out[i].Kind == next.Kind {
			out[i] = next
			return out
		}
	}
	return append(out, next)
}

func overlayView(spec appspec.AppSpec, v views.View, sc appspec.ViewSpec, m appspec.ModelSpec) views.View {
	v.Name = sc.Name
	v.DefaultView = sc.DefaultView
	v.Views = append([]string{}, sc.Views...)
	v.GroupBy = append([]string{}, sc.GroupBy...)
	if cols := sc.EffectiveColumns(); v.Kind == views.ListView && len(cols) > 0 {
		v.Columns = columnsFromView(m, cols)
	}
	if v.Kind == views.FormView && (len(sc.FormView) > 0 || len(sc.Columns) > 0) {
		v.Fields, v.Groups = fieldsFromView(spec, m, sc)
	}
	if v.Kind == views.ListView {
		if link := pageComponentParentLink(spec, sc.Name); link != "" {
			v.ParentLink = link
		}
	}
	if len(sc.Filters) > 0 {
		v.FilterPresets = filterPresetsFromList(sc.Filters)
	}
	v.ItemClick = sc.ItemClick
	v.ItemForm = sc.ItemForm
	v.ItemOpen = sc.ItemOpen
	v.Actions = actionsFromView(sc.Actions)
	v.Label = sc.Label
	v.LabelKey = sc.LabelKey
	v.LinesAddRow = sc.LinesAddRow
	return v
}

func actionsFromView(actions []appspec.ViewActionSpec) []views.ViewAction {
	if len(actions) == 0 {
		return nil
	}
	out := make([]views.ViewAction, 0, len(actions))
	for _, a := range actions {
		domain, _ := appspec.EncodeFilterDomain(a.Domain)
		args := map[string]any{}
		for k, v := range a.Args {
			args[k] = v
		}
		out = append(out, views.ViewAction{
			ID: a.ID, Label: a.Label, LabelKey: a.LabelKey, Command: a.Command,
			Args: args, Domain: domain, Variant: a.Variant,
		})
	}
	return out
}

func columnsFromView(m appspec.ModelSpec, cols []appspec.ViewColumnSpec) []views.Column {
	sorted := append([]appspec.ViewColumnSpec(nil), cols...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Order < sorted[j].Order })
	out := make([]views.Column, 0, len(sorted))
	for _, c := range sorted {
		label := pascal(c.Field)
		if f, ok := fieldByName(m, c.Field); ok {
			label = pascal(f.Name)
		}
		out = append(out, views.Column{
			Key: c.Field, Label: label, Width: c.Width, Align: c.Align,
			Hidden: c.Hidden, Widget: c.Widget, Span: c.Span.Int(), Order: c.Order,
		})
	}
	return out
}

func fieldsFromView(spec appspec.AppSpec, m appspec.ModelSpec, sc appspec.ViewSpec) ([]views.Field, []views.ViewGroup) {
	page := pageNameFromCatalogView(sc.Name)
	ctx := formItemCtx{spec: spec, page: page}
	if len(sc.FormView) > 0 {
		layoutMode, rootItems := sc.FormView.RootItems()
		layout := append([]appspec.ViewFormItem(nil), rootItems...)
		appspec.SortFormItems(layout)
		fields := viewFields(m, "view", appspec.FlattenFormFieldSpecs(sc.FormView))
		return fields, []views.ViewGroup{{
			ID: "view", Layout: layoutMode, Items: formItemsFromSpec(layout, ctx),
		}}
	}
	fields := append([]views.Field(nil), viewFields(m, "", sc.Columns)...)
	return fields, nil
}

type formItemCtx struct {
	spec appspec.AppSpec
	page string
}

func pageNameFromCatalogView(viewName string) string {
	viewName = strings.TrimSpace(viewName)
	if i := strings.LastIndex(viewName, "."); i > 0 {
		return viewName[:i]
	}
	return viewName
}

func pageComponentParentLink(spec appspec.AppSpec, catalogView string) string {
	id := strings.TrimSpace(catalogView)
	if i := strings.LastIndex(id, "."); i > 0 {
		id = id[i+1:]
	}
	for _, c := range spec.PageComponents {
		if c.ID == id && strings.TrimSpace(c.ParentLink) != "" {
			return strings.TrimSpace(c.ParentLink)
		}
	}
	return ""
}

func formItemsFromSpec(items []appspec.ViewFormItem, ctx formItemCtx) []views.FormItem {
	out := make([]views.FormItem, 0, len(items))
	for _, item := range items {
		out = append(out, formItemFromSpec(item, ctx))
	}
	return out
}

func resolveFormComponent(ctx formItemCtx, componentID, use string) (app, view, parentLink string, err error) {
	componentID = strings.TrimSpace(componentID)
	use = strings.TrimSpace(use)
	if use != "" {
		srcApp, srcID, perr := parsePageComponentUseRef(use)
		if perr != nil {
			return "", "", "", perr
		}
		srcPath := filepath.Join("apps", srcApp, "app.yaml")
		src, lerr := appspec.LoadFile(srcPath)
		if lerr != nil {
			return "", "", "", lerr
		}
		cat := appspec.CatalogViewForComponent(src.Pages, srcID)
		if cat == "" {
			return "", "", "", fmt.Errorf("no page mounts component %q in app %q", srcID, srcApp)
		}
		link := ""
		if pc, ok := appspec.PageComponentByID(src.PageComponents, srcID); ok {
			link = strings.TrimSpace(pc.ParentLink)
		}
		return srcApp, cat, link, nil
	}
	if componentID == "" {
		return "", "", "", fmt.Errorf("component ref is empty")
	}
	for _, c := range ctx.spec.PageComponents {
		if c.ID != componentID {
			continue
		}
		if srcApp := strings.TrimSpace(c.SourceApp); srcApp != "" {
			srcPath := filepath.Join("apps", srcApp, "app.yaml")
			src, lerr := appspec.LoadFile(srcPath)
			if lerr != nil {
				return "", "", "", lerr
			}
			srcID := strings.TrimSpace(c.SourceComponent)
			if srcID == "" {
				srcID = componentID
			}
			cat := appspec.CatalogViewForComponent(src.Pages, srcID)
			if cat == "" {
				return "", "", "", fmt.Errorf("no page mounts component %q in app %q", srcID, srcApp)
			}
			return srcApp, cat, strings.TrimSpace(c.ParentLink), nil
		}
		appName := ctx.spec.Name
		cat := ctx.page + "." + componentID
		if v := appspec.CatalogViewForComponent(ctx.spec.Pages, componentID); v != "" {
			cat = v
		}
		return appName, cat, strings.TrimSpace(c.ParentLink), nil
	}
	return "", "", "", fmt.Errorf("unknown pageComponent %q", componentID)
}

func parsePageComponentUseRef(use string) (app, id string, err error) {
	use = strings.TrimSpace(use)
	i := strings.Index(use, ".")
	if i <= 0 || i >= len(use)-1 {
		return "", "", fmt.Errorf("use %q must be app.componentId", use)
	}
	return strings.TrimSpace(use[:i]), strings.TrimSpace(use[i+1:]), nil
}

func fillComponentItem(out *views.FormItem, ctx formItemCtx, componentID, use string) {
	appName, view, link, err := resolveFormComponent(ctx, componentID, use)
	if err != nil {
		return
	}
	out.ComponentApp = appName
	out.ComponentView = view
	out.ParentLink = link
}

func formItemFromSpec(item appspec.ViewFormItem, ctx formItemCtx) views.FormItem {
	switch item.Kind {
	case appspec.FormItemHTML:
		return views.FormItem{Kind: "html", HTML: item.HTML, Order: item.Order, Span: item.Span.Int(), SpanTrack: item.Span.String()}
	case appspec.FormItemRow:
		return views.FormItem{Kind: "row", Order: item.Order, SpanTrack: item.Span.String(), Children: formItemsFromSpec(item.Children, ctx)}
	case appspec.FormItemCol:
		return views.FormItem{Kind: "col", Order: item.Order, SpanTrack: item.Span.String(), Children: formItemsFromSpec(item.Children, ctx)}
	case appspec.FormItemGroup:
		return views.FormItem{
			Kind: "group", Label: item.Label, LabelKey: item.LabelKey,
			Order: item.Order, SpanTrack: item.Span.String(),
			Children: formItemsFromSpec(item.Children, ctx),
		}
	case appspec.FormItemNotebook:
		return views.FormItem{Kind: "notebook", Children: formItemsFromSpec(item.Children, ctx)}
	case appspec.FormItemTab:
		out := views.FormItem{
			Kind: "tab", Label: item.Label, LabelKey: item.LabelKey,
			Component: item.Component, Use: item.Use,
			Children: formItemsFromSpec(item.Children, ctx),
		}
		if item.Component != "" || item.Use != "" {
			fillComponentItem(&out, ctx, item.Component, item.Use)
		}
		return out
	case appspec.FormItemComponent:
		out := views.FormItem{Kind: "component", Component: item.Component, Use: item.Use}
		fillComponentItem(&out, ctx, item.Component, item.Use)
		return out
	case appspec.FormItemBox:
		children := formItemsFromSpec(item.Children, ctx)
		return views.FormItem{
			Kind: "box", Tag: item.Tag, Class: item.Class,
			Span: item.Span.Int(), SpanTrack: item.Span.String(), Order: item.Order, Columns: item.Columns, Children: children,
		}
	default:
		return views.FormItem{
			Kind: "field", FieldKey: item.Field, Span: item.Span.Int(), SpanTrack: item.Span.String(), Order: item.Order,
		}
	}
}

func viewFields(m appspec.ModelSpec, group string, cols []appspec.ViewColumnSpec) []views.Field {
	sorted := append([]appspec.ViewColumnSpec(nil), cols...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Order < sorted[j].Order })
	out := make([]views.Field, 0, len(sorted))
	for _, c := range sorted {
		f, ok := fieldByName(m, c.Field)
		item := views.Field{
			Key: c.Field, Label: pascal(c.Field), Span: c.Span.Int(), Widget: c.Widget,
			Group: group, Order: c.Order, Width: c.Width, Align: c.Align,
		}
		if ok {
			item.Label = pascal(f.Name)
			item.Type = f.CanonicalType()
			item.Required = f.Required
			item.Readonly = f.Readonly
			item.Relation = f.Relation
			item.Inverse = f.Inverse
			item.Values = append([]string{}, f.Values...)
			if f.Default != nil {
				item.Default = strings.TrimSpace(fmt.Sprint(f.Default))
			}
		}
		out = append(out, item)
	}
	return out
}
