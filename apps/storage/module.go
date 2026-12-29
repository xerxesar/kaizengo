package storage

//go:generate go run ../../cmd/kaizengo gen-types storage

import (
	"fmt"

	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
	"kaizengo/internal/platform/storage/s3"
	"kaizengo/internal/runtime/engine"
)

const appName = "storage"
const appVersion = "0.1.0"

func init() {
	var svc *Service
	module.Register(engine.New(engine.Options{
		AppName:    appName,
		Version:    appVersion,
		AutoSchema: true,
		Setup: func(host *module.Host, events *engine.EventsSetup) error {
			cfg := pstorage.ConfigFromEnv()
			var backend pstorage.Backend
			if cfg.Configured() {
				client, err := s3.New(cfg)
				if err != nil {
					return fmt.Errorf("%s: configure s3 backend: %w", appName, err)
				}
				backend = client
			} else {
				host.Log.Warn("storage backend not configured; set KaizenGo_S3_ENDPOINT, KaizenGo_S3_ACCESS_KEY and KaizenGo_S3_SECRET_KEY")
			}
			svc = NewService(events.Models, cfg, backend)
			host.Provide(pstorage.ServiceName, svc)
			registerGQL(host, svc)
			return nil
		},
		Mount: func(host *module.Host) error {
			h := &handlers{svc: svc, host: host}
			host.Router.Post("/api/storage/files", h.upload)
			host.Router.Get("/api/storage/files/{id}", h.serve)
			host.Router.Head("/api/storage/files/{id}", h.serve)
			host.Router.Delete("/api/storage/files/{id}", h.remove)
			host.Router.Get("/api/storage/public/{id}", h.servePublic)
			host.Router.Head("/api/storage/public/{id}", h.servePublic)
			return nil
		},
	}))
}
