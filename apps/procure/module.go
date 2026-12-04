package procure

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "procure",
		Version:    "0.2.2",
		AutoSchema: true,
	}))
}
