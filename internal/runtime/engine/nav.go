package engine

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/domain/views"
	"kaizengo/internal/runtime/extension"
)

func menuCatalog(spec appspec.AppSpec) []views.Menu {
	return extension.BuildMenuCatalog(spec.Name, spec.Menus)
}
