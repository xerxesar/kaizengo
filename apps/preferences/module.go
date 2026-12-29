package preferences

//go:generate go run ../../cmd/kaizengo gen-types preferences

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

const appName = "preferences"
const appVersion = "0.1.0"

func init() {
	module.Register(engine.New(engine.Options{
		AppName: appName,
		Version: appVersion,
		Setup: func(host *module.Host, events *engine.EventsSetup) error {
			registerGQL(host, NewStore(events.Pool, events.Schema))
			return nil
		},
	}))
}
