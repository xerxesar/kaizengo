package appspec

import (
	"fmt"
	"path/filepath"
	"strings"
)

// ResolvePageComponentUses expands pageComponents with use: app.componentId by
// copying the target from a dependency app (must appear in depends:).
func ResolvePageComponentUses(spec AppSpec, appsRoot string) (AppSpec, error) {
	if appsRoot == "" {
		appsRoot = "apps"
	}
	changed := true
	for changed {
		changed = false
		var next []PageComponentSpec
		for _, c := range spec.PageComponents {
			use := strings.TrimSpace(c.Use)
			if use == "" {
				next = append(next, c)
				continue
			}
			srcApp, srcID, err := parsePageComponentUse(use)
			if err != nil {
				return AppSpec{}, err
			}
			if !dependsOn(spec.Depends, srcApp) {
				return AppSpec{}, fmt.Errorf("pageComponent %q use %q requires depends on %q", c.ID, use, srcApp)
			}
			srcPath := filepath.Join(appsRoot, srcApp, "app.yaml")
			src, err := LoadFile(srcPath)
			if err != nil {
				return AppSpec{}, fmt.Errorf("pageComponent %q use %q: %w", c.ID, use, err)
			}
			base, ok := pageComponentByID(src.PageComponents, srcID)
			if !ok {
				return AppSpec{}, fmt.Errorf("pageComponent %q use %q: %s has no pageComponent %q", c.ID, use, srcApp, srcID)
			}
			merged := overlayPageComponent(base.asComponent(), c.asComponent())
			merged.Use = ""
			if merged.SourceApp == "" {
				merged.SourceApp = srcApp
			}
			if merged.SourceComponent == "" {
				merged.SourceComponent = srcID
			}
			next = append(next, PageComponentSpec(merged))
			changed = true
		}
		spec.PageComponents = next
	}
	return spec, nil
}

func parsePageComponentUse(use string) (app, id string, err error) {
	use = strings.TrimSpace(use)
	i := strings.Index(use, ".")
	if i <= 0 || i >= len(use)-1 {
		return "", "", fmt.Errorf("use %q must be app.componentId", use)
	}
	app = strings.TrimSpace(use[:i])
	id = strings.TrimSpace(use[i+1:])
	if app == "" || id == "" || !nameRe.MatchString(id) {
		return "", "", fmt.Errorf("invalid use %q", use)
	}
	return app, id, nil
}

func dependsOn(deps []string, app string) bool {
	for _, d := range deps {
		if d == app {
			return true
		}
	}
	return false
}

func pageComponentByID(list []PageComponentSpec, id string) (PageComponentSpec, bool) {
	return PageComponentByID(list, id)
}

// PageComponentByID finds a reusable widget by id.
func PageComponentByID(list []PageComponentSpec, id string) (PageComponentSpec, bool) {
	for _, c := range list {
		if c.ID == id {
			return c, true
		}
	}
	return PageComponentSpec{}, false
}

// overlayPageComponent applies local overrides onto a copied base component.
func overlayPageComponent(base, layer ViewComponentSpec) ViewComponentSpec {
	out := base
	if layer.ID != "" {
		out.ID = layer.ID
	}
	if strings.TrimSpace(layer.Kind) != "" {
		out.Kind = layer.Kind
	}
	if strings.TrimSpace(layer.Model) != "" {
		out.Model = layer.Model
	}
	if layer.Label != "" {
		out.Label = layer.Label
	}
	if layer.LabelKey != "" {
		out.LabelKey = layer.LabelKey
	}
	if layer.DefaultView != "" {
		out.DefaultView = layer.DefaultView
	}
	if len(layer.Views) > 0 {
		out.Views = append([]string(nil), layer.Views...)
	}
	if len(layer.GroupBy) > 0 {
		out.GroupBy = append([]string(nil), layer.GroupBy...)
	}
	if len(layer.Columns) > 0 {
		out.Columns = append([]ViewColumnSpec(nil), layer.Columns...)
	}
	if len(layer.FormView) > 0 {
		out.FormView = layer.FormView
	}
	if len(layer.Filters) > 0 {
		out.Filters = append([]FilterPresetSpec(nil), layer.Filters...)
	}
	if layer.ItemClick != "" {
		out.ItemClick = layer.ItemClick
	}
	if layer.ItemForm != "" {
		out.ItemForm = layer.ItemForm
	}
	if layer.ItemOpen != "" {
		out.ItemOpen = layer.ItemOpen
	}
	if len(layer.Actions) > 0 {
		out.Actions = append([]ViewActionSpec(nil), layer.Actions...)
	}
	if layer.ParentLink != "" {
		out.ParentLink = layer.ParentLink
	}
	if layer.LinesAddRow != "" {
		out.LinesAddRow = layer.LinesAddRow
	}
	if layer.Map != nil {
		out.Map = layer.Map
	}
	if layer.SourceApp != "" {
		out.SourceApp = layer.SourceApp
	}
	if layer.SourceComponent != "" {
		out.SourceComponent = layer.SourceComponent
	}
	return out
}

// PageHasComponent reports whether the named page layout mounts componentID.
func PageHasComponent(pages []PageSpec, pageName, componentID string) bool {
	pg := strings.TrimSpace(pageName)
	id := strings.TrimSpace(componentID)
	if pg == "" || id == "" {
		return false
	}
	for _, p := range pages {
		if p.Name != pg {
			continue
		}
		for _, cid := range componentIDsInLayout(p.Layout) {
			if cid == id {
				return true
			}
		}
	}
	return false
}

// CatalogViewForComponent returns "{Page}.{componentId}" for menu-mounted screens.
func CatalogViewForComponent(pages []PageSpec, componentID string) string {
	id := strings.TrimSpace(componentID)
	if id == "" {
		return ""
	}
	for _, p := range pages {
		for _, cid := range componentIDsInLayout(p.Layout) {
			if cid == id {
				return p.Name + "." + id
			}
		}
	}
	return ""
}
