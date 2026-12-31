// Package apps blank-imports every bundled app so they register via init().
package apps

import (
	_ "kaizengo/apps/ai"
	_ "kaizengo/apps/appman"
	_ "kaizengo/apps/audit"
	_ "kaizengo/apps/auth"
	_ "kaizengo/apps/automation"
	_ "kaizengo/apps/billing"
	_ "kaizengo/apps/calendar"
	_ "kaizengo/apps/forms"
	_ "kaizengo/apps/hellospec"
	_ "kaizengo/apps/home"
	_ "kaizengo/apps/identity"
	_ "kaizengo/apps/inventory"
	_ "kaizengo/apps/maintenance"
	_ "kaizengo/apps/maps"
	_ "kaizengo/apps/mines"
	_ "kaizengo/apps/permissions"
	_ "kaizengo/apps/preferences"
	_ "kaizengo/apps/procure"
	_ "kaizengo/apps/settings"
	_ "kaizengo/apps/storage"
	_ "kaizengo/apps/duties"
	_ "kaizengo/apps/typesense"
	_ "kaizengo/apps/website"
	_ "kaizengo/apps/workforce"
)
