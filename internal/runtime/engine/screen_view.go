package engine

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"kaizengo/internal/domain/acl"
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
			out = publishScreen(out, spec, sc)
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

func publishScreen(out []views.View, spec appspec.AppSpec, sc appspec.ViewSpec) []views.View {
	injection := newHistoryInjection(sc, dutyTargetModels(spec))
	root := layoutNode(sc.ResolvedLayout())
	expanded := injection.expand(root, "column")
	tree := expanded[0]
	ids := make([]string, 0, len(sc.Components)+len(injection.addedIDs))
	for _, c := range sc.Components {
		ids = append(ids, c.ID)
	}
	ids = append(ids, injection.addedIDs...)
	next := views.View{Name: sc.Name, Kind: views.ScreenView, Layout: &tree, Components: ids}
	replaced := false
	for i := range out {
		if out[i].Name == sc.Name {
			out[i] = next
			replaced = true
			break
		}
	}
	if !replaced {
		out = append(out, next)
	}
	return append(out, injection.addedViews...)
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
	var next views.View
	if sc.Kind == "map" {
		next = buildMapView(sc)
	} else if sc.Kind == "overview" {
		next = buildOverviewView(sc)
	} else {
		m, ok := modelByName(spec, sc.Model)
		if !ok {
			return out
		}
		if sc.Kind == "relations" {
			next = publishRelationsView(spec, sc, m)
		} else if sc.Kind == "history" {
			next = publishHistoryView(sc)
		} else if sc.Kind == "duties" {
			next = publishDutiesView(sc)
		} else if sc.Kind == "tasks" {
			next = publishTasksView(sc)
		} else {
			var base views.View
			if sc.Kind == "form" {
				base = buildFormView(spec, m)
			} else {
				base = buildListView(spec, m)
			}
			next = overlayView(spec, base, sc, m)
		}
	}
	for i := range out {
		if out[i].Name == sc.Name && out[i].Kind == next.Kind {
			out[i] = next
			return out
		}
	}
	return append(out, next)
}

func buildMapView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:      sc.Name,
		Model:     sc.Model,
		Kind:      views.MapView,
		Label:     sc.Label,
		LabelKey:  sc.LabelKey,
		ItemClick: sc.ItemClick,
		ItemForm:  sc.ItemForm,
		ItemOpen:  sc.ItemOpen,
		Map:       mapViewFromSpec(sc.Map),
	}
}

func mapViewFromSpec(spec *appspec.MapSpec) *views.Map {
	if spec == nil {
		return nil
	}

	out := &views.Map{
		Center:      append([]float64(nil), spec.Center...),
		Zoom:        spec.Zoom,
		Height:      spec.Height,
		TileURL:     spec.TileURL,
		Attribution: spec.Attribution,
		Layers:      make([]views.MapLayer, 0, len(spec.Layers)),
	}

	for _, layer := range spec.Layers {
		visible := layer.Visible == nil || *layer.Visible
		domain, _ := appspec.EncodeFilterDomain(layer.Domain)
		out.Layers = append(out.Layers, views.MapLayer{
			ID:          layer.ID,
			Label:       layer.Label,
			LabelKey:    layer.LabelKey,
			Model:       layer.Model,
			Query:       layer.Query,
			LatField:    layer.LatField,
			LonField:    layer.LonField,
			LabelField:  layer.LabelField,
			TitleField:  layer.TitleField,
			PopupFields: append([]string(nil), layer.PopupFields...),
			Color:       layer.Color,
			Shape:       appspec.NormalizeMapShape(layer.Shape),
			Visible:     visible,
			Domain:      domain,
		})
	}

	return out
}

func calendarFromSpec(spec *appspec.CalendarSpec) *views.Calendar {
	if spec == nil {
		return nil
	}
	return &views.Calendar{
		StartField:    spec.StartField,
		EndField:      spec.EndField,
		TitleField:    spec.TitleField,
		AllDayField:   spec.AllDayField,
		SubtitleField: spec.SubtitleField,
		ColorField:    spec.ColorField,
	}
}

func buildOverviewView(sc appspec.ViewSpec) views.View {
	return views.View{
		Name:      sc.Name,
		Model:     sc.Model,
		Kind:      views.OverviewView,
		Label:     sc.Label,
		LabelKey:  sc.LabelKey,
		ItemClick: sc.ItemClick,
		ItemForm:  sc.ItemForm,
		ItemOpen:  sc.ItemOpen,
		Overview:  overviewFromSpec(sc.Overview),
	}
}

func overviewFromSpec(spec *appspec.OverviewSpec) *views.Overview {
	if spec == nil {
		return nil
	}

	out := &views.Overview{
		Kind:        spec.Kind,
		Model:       spec.Model,
		Query:       spec.Query,
		ChartID:     spec.ChartID,
		XField:      spec.XField,
		YField:      spec.YField,
		SeriesField: spec.SeriesField,
		Measure:     spec.Measure,
		Type:        spec.Type,
		Types:       append([]string(nil), spec.Types...),
		Height:      spec.Height,
		Limit:       spec.Limit,
		Map:         mapViewFromSpec(spec.Map),
	}

	if len(spec.Items) > 0 {
		out.Items = make([]views.OverviewStat, 0, len(spec.Items))

		for _, item := range spec.Items {
			domain, _ := appspec.EncodeFilterDomain(item.Domain)
			out.Items = append(out.Items, views.OverviewStat{
				ID:        item.ID,
				Label:     item.Label,
				LabelKey:  item.LabelKey,
				Hint:      item.Hint,
				HintKey:   item.HintKey,
				Model:     item.Model,
				Query:     item.Query,
				Domain:    domain,
				View:      item.View,
				Href:      item.Href,
				Aggregate: item.Aggregate,
				Field:     item.Field,
			})
		}
	}

	return out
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
	v.Actions = actionsFromView(spec, m, sc.Actions)
	if lf, ok := m.LifecycleField(); ok {
		v.LifecycleField = lf.Name
	}
	v.Label = sc.Label
	v.LabelKey = sc.LabelKey
	v.LinesAddRow = sc.LinesAddRow
	v.Map = mapViewFromSpec(sc.Map)
	v.Calendar = calendarFromSpec(sc.Calendar)
	return v
}

func actionsFromView(spec appspec.AppSpec, m appspec.ModelSpec, actions []appspec.ViewActionSpec) []views.ViewAction {
	if len(actions) == 0 {
		return nil
	}

	out := make([]views.ViewAction, 0, len(actions))
	for _, a := range actions {
		domain, err := actionDomain(m, a)
		if err != nil {
			domain, _ = appspec.EncodeFilterDomain(a.Domain)
		}

		args := map[string]any{}
		for k, v := range a.Args {
			args[k] = v
		}

		out = append(out, views.ViewAction{
			ID: a.ID, Label: a.Label, LabelKey: a.LabelKey, Command: a.Command,
			Resource: actionCommandResource(spec.Name, a.Command),
			Args:     args, Domain: domain, Variant: a.Variant,
		})
	}

	return out
}

func actionDomain(m appspec.ModelSpec, action appspec.ViewActionSpec) (string, error) {
	raw, err := appspec.EncodeFilterDomain(action.Domain)
	if err != nil {
		return "", err
	}

	lifecycle, transition, ok := m.LifecycleTransitionForCommand(action.Command)
	if !ok {
		return raw, nil
	}

	derived := []any{lifecycle.Name, "in", transition.From}
	if strings.TrimSpace(raw) == "" {
		encoded, err := json.Marshal([]any{derived})
		if err != nil {
			return "", err
		}

		return string(encoded), nil
	}

	var clauses []any
	if err := json.Unmarshal([]byte(raw), &clauses); err != nil {
		return raw, nil
	}

	clauses = append(clauses, derived)
	merged, err := json.Marshal(clauses)
	if err != nil {
		return "", err
	}

	return string(merged), nil
}

func actionCommandResource(ownerApp, command string) string {
	app := strings.TrimSpace(ownerApp)
	name := strings.TrimSpace(command)
	if app == "" || name == "" {
		return ""
	}

	if dot := strings.Index(name, "."); dot > 0 && dot < len(name)-1 {
		app = strings.TrimSpace(name[:dot])
		name = strings.TrimSpace(name[dot+1:])
	}

	return acl.CommandResource(app, cqrsFieldName(app, name))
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
			Key: c.Field, Label: label, Width: c.Width, MinWidth: c.MinWidth, MaxWidth: c.MaxWidth,
			Align: c.Align, Hidden: c.Hidden, VisibleWhen: c.VisibleWhen, Widget: c.Widget,
			Autocomplete: c.Autocomplete, CandidateMode: c.CandidateMode,
			AutoCompleteFields: append([]string(nil), c.AutoCompleteFields...),
			Span:               c.Span.Int(), Order: c.Order,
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
		if !appspec.PageHasComponent(ctx.spec.Pages, ctx.page, componentID) {
			if v := appspec.CatalogViewForComponent(ctx.spec.Pages, componentID); v != "" {
				cat = v
			}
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
	out := views.FormItem{
		Kind: "field", FieldKey: item.Field,
		Span: item.Span.Int(), SpanTrack: item.Span.String(),
		Order: item.Order, Class: item.Class,
	}
	switch item.Kind {
	case appspec.FormItemHTML:
		out.Kind = "html"
		out.FieldKey = ""
		out.HTML = item.HTML
	case appspec.FormItemRow:
		out.Kind = "row"
		out.FieldKey = ""
		out.Children = formItemsFromSpec(item.Children, ctx)
	case appspec.FormItemCol:
		out.Kind = "col"
		out.FieldKey = ""
		out.Children = formItemsFromSpec(item.Children, ctx)
	case appspec.FormItemGroup:
		out.Kind = "group"
		out.FieldKey = ""
		out.Label = item.Label
		out.LabelKey = item.LabelKey
		out.FullWidth = item.FullWidth
		out.Children = formItemsFromSpec(item.Children, ctx)
	case appspec.FormItemNotebook:
		out.Kind = "notebook"
		out.FieldKey = ""
		out.Children = formItemsFromSpec(item.Children, ctx)
	case appspec.FormItemTab:
		out.Kind = "tab"
		out.FieldKey = ""
		out.Label = item.Label
		out.LabelKey = item.LabelKey
		out.Component = item.Component
		out.Use = item.Use
		out.Children = formItemsFromSpec(item.Children, ctx)
		if item.Component != "" || item.Use != "" {
			fillComponentItem(&out, ctx, item.Component, item.Use)
		}
	case appspec.FormItemComponent:
		out.Kind = "component"
		out.FieldKey = ""
		out.Component = item.Component
		out.Use = item.Use
		fillComponentItem(&out, ctx, item.Component, item.Use)
	case appspec.FormItemBox:
		out.Kind = "box"
		out.FieldKey = ""
		out.Tag = item.Tag
		out.Class = item.Class
		out.Columns = item.Columns
		out.Children = formItemsFromSpec(item.Children, ctx)
	}
	return out
}

func viewFields(m appspec.ModelSpec, group string, cols []appspec.ViewColumnSpec) []views.Field {
	sorted := append([]appspec.ViewColumnSpec(nil), cols...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Order < sorted[j].Order })
	out := make([]views.Field, 0, len(sorted))
	for _, c := range sorted {
		f, ok := fieldByName(m, c.Field)
		item := views.Field{
			Key: c.Field, Label: pascal(c.Field), Span: c.Span.Int(), Widget: c.Widget,
			Autocomplete: c.Autocomplete, CandidateMode: c.CandidateMode,
			AutoCompleteFields: append([]string(nil), c.AutoCompleteFields...),
			Group:              group, Order: c.Order, Width: c.Width, Align: c.Align, Hidden: c.Hidden,
		}
		if ok {
			item.Label = pascal(f.Name)
			item.Type = f.CanonicalType()
			item.Required = f.Required
			item.Readonly = f.Readonly
			item.EditableIn = append([]string{}, f.EditableIn...)
			item.Relation = f.Relation
			item.Inverse = f.Inverse
			item.Values = append([]string{}, f.Values...)
			item.Validate = fieldValidateFromSpec(f.Validate)
			if f.Default != nil {
				item.Default = strings.TrimSpace(fmt.Sprint(f.Default))
			}
		}
		out = append(out, item)
	}
	return out
}
