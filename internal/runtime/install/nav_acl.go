package app

import (
	"kaizengo/internal/domain/appspec"
)

// RegisterShellNavResource is a no-op: shell nav is not an ACL resource.
// App visibility in the Apps dropdown is implied from view access.
func RegisterShellNavResource(appName string, spec appspec.AppSpec) {}
