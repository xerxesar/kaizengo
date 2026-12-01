package status

//go:generate go run ../../cmd/kaizengo gen-types status

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "status",
		Version: "0.1.0",
	}))
}
