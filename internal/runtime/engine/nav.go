package engine

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/extension"
	"kaizengo/internal/domain/views"
)

func menuCatalog(spec appspec.AppSpec) []views.Menu {
	return extension.BuildMenuCatalog(spec.Name, spec.Menus)
}
