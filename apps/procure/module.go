package procure

import (
	"kaizengo/internal/engine"
	"kaizengo/internal/module"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "procure",
		Version:    "0.1.0",
		AutoSchema: true,
	}))
}
