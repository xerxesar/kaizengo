package engine

import (
	"strings"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
)

func publishRelationsView(spec appspec.AppSpec, sc appspec.ViewSpec, parent appspec.ModelSpec) views.View {
	comp := appspec.ViewComponentSpec{
		Model: sc.Model, RelationsMode: sc.RelationsMode,
		Relations: sc.Relations, Label: sc.Label, LabelKey: sc.LabelKey,
		Depth: sc.Depth, Levels: sc.Levels,
	}
	groups := relationGroupsForComponent(spec, parent, comp)
	return views.View{
		Name: sc.Name, Kind: views.RelationsView, Model: sc.Model,
		Label: sc.Label, LabelKey: sc.LabelKey,
		RelationGroups: groups,
	}
}

func relationGroupsForComponent(spec appspec.AppSpec, parent appspec.ModelSpec, comp appspec.ViewComponentSpec) []views.RelationGroup {
	mode := appspec.RelationsModeValue(comp.RelationsMode)
	defaultDepth := appspec.RelationDepth(comp.Depth, comp.Levels, 1)
	merged := appspec.MergeRelationGroups(mode, appspec.AutoRelationGroups(spec, parent), comp.Relations)
	out := make([]views.RelationGroup, 0, len(merged))
	for _, g := range merged {
		out = append(out, resolveRelationGroup(spec, parent, g, defaultDepth))
	}
	return out
}

func resolveRelationGroup(spec appspec.AppSpec, parent appspec.ModelSpec, g appspec.RelationGroupSpec, defaultDepth int) views.RelationGroup {
	id := strings.TrimSpace(g.ID)
	if id == "" {
		id = strings.TrimSpace(g.Field)
	}
	out := views.RelationGroup{
		ID: id, Label: g.Label, LabelKey: g.LabelKey, Field: strings.TrimSpace(g.Field),
		LabelField: strings.TrimSpace(g.LabelField), ItemForm: g.ItemForm, ItemList: g.ItemList,
		ItemOpen: g.ItemOpen, OpenMode: g.OpenMode, DefaultOpen: g.DefaultOpen,
		Depth:      appspec.RelationDepth(g.Depth, g.Levels, defaultDepth),
		ParentLink: strings.TrimSpace(g.ParentLink),
	}
	if target := strings.TrimSpace(g.Target); target != "" {
		if ref, ok := appspec.ParseRelation(target); ok {
			out.TargetApp = ref.App
			if out.TargetApp == "" {
				out.TargetApp = spec.Name
			}
			out.TargetModel = ref.Model
		}
	}

	if f, ok := fieldByName(parent, g.Field); ok && out.TargetModel == "" {
		out.Kind = f.CanonicalType()
		if ref, ok := f.ResolveRelation(spec.Name); ok {
			out.TargetApp = ref.App
			if out.TargetApp == "" {
				out.TargetApp = spec.Name
			}
			out.TargetModel = ref.Model
		}
		if f.CanonicalType() == appspec.TypeOne2Many && out.ParentLink == "" {
			out.ParentLink = f.Inverse
		}
	} else if out.TargetModel != "" && out.Kind == "" {
		if strings.TrimSpace(g.Query) != "" || g.Domain != nil {
			out.Kind = "query"
		} else {
			out.Kind = "scalar"
		}
	}

	if out.Kind == "" {
		out.Kind = "query"
	}

	domain, _ := appspec.EncodeFilterDomain(g.Domain)
	out.Domain = domain

	app := out.TargetApp
	if app == "" {
		app = spec.Name
	}
	if q := strings.TrimSpace(g.Query); q != "" {
		out.ListQuery = qualifyQueryName(app, q)
	} else if out.TargetModel != "" {
		targetSpec := spec
		if app != spec.Name {
			if loaded, err := appspec.LoadFile("apps/" + app + "/app.yaml"); err == nil {
				targetSpec = loaded
			}
		}
		out.ListQuery, out.GetQuery, _, _, _ = cqrsBindingsForModel(targetSpec, out.TargetModel)
	}
	if out.ParentLink == "" && out.Kind == appspec.TypeOne2Many {
		out.ParentLink = defaultParentLink(spec, out.TargetApp, out.TargetModel, parent.Name)
	}
	if out.LabelField == "" {
		out.LabelField = defaultLabelField(out.TargetModel)
	}
	return out
}

func defaultLabelField(model string) string {
	switch model {
	case "catalog_item", "product":
		return "name"
	case "user":
		return "email"
	case "run":
		return "workflow"
	default:
		return "title"
	}
}

func defaultParentLink(spec appspec.AppSpec, app, model, parentModel string) string {
	target, err := appspec.LoadFile("apps/" + app + "/app.yaml")
	if err != nil {
		return ""
	}
	m, ok := modelByName(target, model)
	if !ok {
		return ""
	}
	for _, f := range m.Fields {
		if f.CanonicalType() != appspec.TypeMany2One {
			continue
		}
		ref, ok := f.ResolveRelation(app)
		if !ok {
			continue
		}
		if ref.App != "" && ref.App != spec.Name {
			continue
		}
		if ref.Model == parentModel {
			return f.Name
		}
	}
	return ""
}

func qualifyQueryName(app, q string) string {
	q = strings.TrimSpace(q)
	if strings.Contains(q, ".") {
		return q
	}
	return app + "." + q
}
