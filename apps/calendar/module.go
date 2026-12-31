package calendar

//go:generate go run ../../cmd/kaizengo gen-types calendar

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appVersion = "0.1.0"

func init() {
	module.Register(engine.New(engine.Options{
		AppName:    "calendar",
		Version:    appVersion,
		AutoSchema: true,
	}))
}
