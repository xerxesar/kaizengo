//go:generate go run ../../cmd/kaizengo gen-types maps

package maps

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appVersion = "0.1.0"

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "maps",
		Version:    appVersion,
		AutoSchema: true,
	}))
}
