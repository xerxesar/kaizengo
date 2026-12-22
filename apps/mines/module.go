package mines

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "mines",
		Version:    "0.2.0",
		AutoSchema: true,
	}))
}
