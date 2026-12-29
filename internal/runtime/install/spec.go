package app

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
)

// LoadAppSpec reads apps/<name>/app.yaml.
func LoadAppSpec(name string) (appspec.AppSpec, error) {
	return appspec.LoadApp(name)
}

// MustAppSpec loads apps/<name>/app.yaml or panics.
func MustAppSpec(name string) appspec.AppSpec {
	spec, err := LoadAppSpec(name)
	if err != nil {
		panic("app spec " + name + ": " + err.Error())
	}
	return spec
}

// ManifestFromSpec builds a module manifest from a parsed app spec.
func ManifestFromSpec(spec appspec.AppSpec, version string) module.Manifest {
	if version == "" {
		version = "0.1.0"
	}
	return module.Manifest{
		Name:        spec.Name,
		Version:     version,
		Summary:     spec.Summary,
		Depends:     spec.Depends,
		Installable: true,
	}
}

// RegisterNavFromSpec adds a shell menu entry from spec.nav.
func RegisterNavFromSpec(host *module.Host, appName string, spec appspec.AppSpec) {
	nav := spec.Nav
	route := nav.Route
	if route == "" {
		route = appName
	}
	titleKey := nav.LabelKey
	title := nav.Label
	if titleKey == "" {
		titleKey = "nav." + appName
	}
	if title == "" {
		title = spec.Title
	}
	host.RegisterNav(module.NavEntry{
		ID:         appName,
		TitleKey:   titleKey,
		Title:      title,
		Summary:    spec.Summary,
		Route:      route,
		Icon:       appspec.ResolveIconRef(appName, spec.Icon),
		Color:      spec.Color,
		Categories: append([]string(nil), spec.Categories...),
		Order:      nav.Order,
	})
	RegisterShellNavResource(appName, spec)
}

// ReplaceNavFromSpec inserts or updates the shell menu entry from spec.nav.
func ReplaceNavFromSpec(host *module.Host, appName string, spec appspec.AppSpec) {
	nav := spec.Nav
	route := nav.Route
	if route == "" {
		route = appName
	}
	titleKey := nav.LabelKey
	title := nav.Label
	if titleKey == "" && title == "" {
		titleKey = "nav." + appName
	}
	if title == "" {
		title = spec.Title
	}
	host.ReplaceNav(module.NavEntry{
		ID:         appName,
		TitleKey:   titleKey,
		Title:      title,
		Summary:    spec.Summary,
		Route:      route,
		Icon:       appspec.ResolveIconRef(appName, spec.Icon),
		Color:      spec.Color,
		Categories: append([]string(nil), spec.Categories...),
		Order:      nav.Order,
	})
	RegisterShellNavResource(appName, spec)
}
