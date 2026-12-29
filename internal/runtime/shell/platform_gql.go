package shell

import (
	"kaizengo/internal/host/module"
	chartpresetgql "kaizengo/internal/platform/chartpresets/gql"
	i18ngql "kaizengo/internal/platform/i18n/gql"
	listpresetgql "kaizengo/internal/platform/listpresets/gql"
	searchgql "kaizengo/internal/platform/search/gql"
)

// RegisterPlatformGraphQL adds shell-facing platform queries (i18n, presets, search).
// Call after app Setup so locale catalogs are loaded.
func RegisterPlatformGraphQL(host *module.Host) {
	i18ngql.Register(host)
	listpresetgql.Register(host)
	chartpresetgql.Register(host)
	searchgql.Register(host)
}
