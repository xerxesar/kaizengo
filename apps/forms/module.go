package forms

//go:generate go run ../../cmd/kaizengo gen-types forms

import (
	"log"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("forms", "shareQuestionForm", shareQuestionForm)

	var models *engine.ModelRegistry
	module.Register(engine.New(engine.Options{
		AppName:    "forms",
		Version:    "0.1.0",
		AutoSchema: true,
		Setup: func(host *module.Host, events *engine.EventsSetup) error {
			models = events.Models
			// A failed seed must never take the whole app down.
			if err := seedWebsiteForm(host, events); err != nil {
				log.Printf("forms: website form seed failed (continuing): %v", err)
			}
			return nil
		},
		// Public customer API: intentionally outside the session-protected
		// /graphql group. Access is granted per-form by the unguessable
		// share token (256-bit, rotatable, expirable) — see public.go.
		Mount: func(host *module.Host) error {
			h := &publicHandlers{models: models}
			assets := &staffAssetHandlers{models: models}
			host.Router.Get("/api/forms/public/{token}", h.get)
			host.Router.Post("/api/forms/public/{token}/answers", h.saveAnswers)
			host.Router.Post("/api/forms/public/{token}/approve", h.approve)
			host.Router.Post("/api/forms/public/{token}/upload", h.uploadAsset)
			host.Router.Get("/api/forms/public/{token}/assets/{assetId}", h.serveAsset)
			host.Router.Post("/api/forms/assets", assets.upload)
			host.Router.Get("/api/forms/assets/{id}", assets.serve)
			return nil
		},
	}))
}
