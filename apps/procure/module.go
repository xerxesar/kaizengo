package procure

import (
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "procure",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}
