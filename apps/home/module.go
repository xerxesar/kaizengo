package home

//go:generate go run ../../cmd/kaizengo gen-types home

import (
	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appVersion = "0.1.0"

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "home",
		Version: appVersion,
		Setup: func(host *module.Host, _ *engine.EventsSetup) error {
			spec, err := appspec.LoadApp("home")
			if err != nil {
				return err
			}
			return registerInboxModels(host, spec)
		},
	}))
}
