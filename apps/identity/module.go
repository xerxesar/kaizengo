package identity

//go:generate go run ../../cmd/kaizengo gen-types identity

import (
	"kaizengo/internal/runtime/engine"
	"kaizengo/internal/host/module"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "identity",
		Version: "0.1.0",
		Setup:   seed,
	}).Hooks("user", userHooks()))
}
