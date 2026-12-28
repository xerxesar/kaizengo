package website

//go:generate go run ../../cmd/kaizengo gen-types website

import (
	"log"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	engine.RegisterCommandHandler("website", "publishContent", publishContent)
	engine.RegisterCommandHandler("website", "unpublishContent", unpublishContent)
	engine.RegisterCommandHandler("website", "translatePage", translatePage)
	engine.RegisterCommandHandler("website", "translateContentEntry", translateContentEntry)

	var models *engine.ModelRegistry
	module.Register(engine.New(engine.Options{
		AppName:    "website",
		Version:    "0.1.0",
		AutoSchema: true,
		Setup: func(host *module.Host, events *engine.EventsSetup) error {
			models = events.Models
			// A failed seed must never take the whole app down.
			if err := seedStarterSite(host, events); err != nil {
				log.Printf("website: starter site seed failed (continuing): %v", err)
			}
			return nil
		},
		Mount: func(host *module.Host) error {
			h := &publicHandlers{models: models, host: host}
			d := &distHandlers{models: models, host: host}

			// Public website serving: each site's uploaded prebuilt dist is served
			// on the platform port at /s/<siteSlug>/... (SPA fallback to index.html).
			host.Router.Get("/s/{siteSlug}", d.redirectToSlash)
			host.Router.Get("/s/{siteSlug}/*", d.serveDist)

			// Staff dist upload endpoints (session + ACL).
			host.Router.Post("/api/website/sites/{siteId}/dist", d.uploadDist)
			host.Router.Delete("/api/website/sites/{siteId}/dist", d.deleteDist)
			host.Router.Post("/api/website/sites/{siteId}/seed", d.reloadSeed)

			// Published-only content API for custom frontends.
			host.Router.Get("/api/website/public/resolve", h.resolveSite)
			host.Router.Get("/api/website/public/sites/{siteSlug}", h.getSite)
			host.Router.Get("/api/website/public/sites/{siteSlug}/pages/{pageSlug}", h.getPublishedPage)
			host.Router.Get("/api/website/public/sites/{siteSlug}/pages", h.listPublishedPages)
			host.Router.Get("/api/website/public/sites/{siteSlug}/entries", h.listPublishedEntries)
			host.Router.Get("/api/website/public/sites/{siteSlug}/posts", h.listPublishedEntries)
			host.Router.Post("/api/website/public/sites/{siteSlug}/graphql", h.publicGraphQL)
			host.Router.Get("/api/website/public/sites/{siteSlug}/categories", h.listCategories)
			host.Router.Get("/api/website/public/sites/{siteSlug}/tags", h.listTags)
			host.Router.Get("/api/website/public/sites/{siteSlug}/content", h.resolveContent)
			host.Router.Get("/api/website/public/sites/{siteSlug}/navigation", h.getNavigation)
			host.Router.Get("/api/website/public/sites/{siteSlug}/sitemap", h.sitemap)
			host.Router.Get("/api/website/public/sites/{siteSlug}/robots", h.robotsTxt)
			return nil
		},
	}))
}
