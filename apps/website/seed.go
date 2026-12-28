package website

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"strings"

	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

type seedBlock struct {
	Type  string         `json:"type"`
	Props map[string]any `json:"props"`
}

func layoutJSON(blocks ...seedBlock) string {
	b, err := json.Marshal(map[string]any{
		"schemaVersion": 1,
		"content":       blocks,
	})
	if err != nil {
		return `{"schemaVersion":1,"content":[]}`
	}
	return string(b)
}

func pageLayout(blocks ...seedBlock) string { return layoutJSON(blocks...) }

func entryData(html string) string {
	b, err := json.Marshal(map[string]any{
		"body": map[string]any{"html": html},
	})
	if err != nil {
		return `{}`
	}
	return string(b)
}

const kaizenHomeHTML = `
<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Why KaizenGo</p>
    <h2>Build integrated operations without fighting the stack</h2>
    <p class="kg-lead">KaizenGo is a modular host for operational software: apps register themselves, share a React shell with login, and compose GraphQL from a declarative spec. Domain apps stay close to the business; the platform handles auth, ACL, workflows, jobs, search and i18n.</p>
  </div>
  <div class="kg-grid kg-grid-3">
    <div class="kg-card">
      <div class="kg-num">01</div>
      <h3>Spec-driven apps</h3>
      <p>Declare models, queries, commands, views, menus, ACL and locales in <code>app.yaml</code>. The engine gives you CRUD, GraphQL, navigation and permissions from one source of truth.</p>
    </div>
    <div class="kg-card">
      <div class="kg-num">02</div>
      <h3>Shared React shell</h3>
      <p>One React SPA for every app: K components for tables, forms, trees, kanban and maps, theme tokens, keyboard shortcuts and bilingual catalogs with RTL support.</p>
    </div>
    <div class="kg-card">
      <div class="kg-num">03</div>
      <h3>Composable API</h3>
      <p>GraphQL is assembled from app specs. Native CLI clients use the same API, and out-of-process Go apps extend the platform through gRPC plugins.</p>
    </div>
    <div class="kg-card">
      <div class="kg-num">04</div>
      <h3>Workflow &amp; tasks</h3>
      <p>Approvals, human gates, escalations and scheduled jobs run on the platform workflow engine and integrate with any domain record.</p>
    </div>
    <div class="kg-card">
      <div class="kg-num">05</div>
      <h3>Multi-tenant ready</h3>
      <p>Organizations, companies, sites and projects scope the data and UI. RBAC permissions guard queries, commands and fields.</p>
    </div>
    <div class="kg-card">
      <div class="kg-num">06</div>
      <h3>Built to extend</h3>
      <p>Add apps without forking the core. Dynamic domains, app extensions, plugins and the in-web CLI make the platform yours.</p>
    </div>
  </div>
</section>

<section class="kg-section kg-band">
  <div class="kg-metrics">
    <div class="kg-stat"><strong>3+1</strong><span>architecture layers</span></div>
    <div class="kg-stat"><strong>GraphQL</strong><span>single client API</span></div>
    <div class="kg-stat"><strong>Go + React</strong><span>host &amp; shared shell</span></div>
    <div class="kg-stat"><strong>gRPC</strong><span>out-of-process apps</span></div>
  </div>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">The architecture</p>
    <h2>One platform, three layers plus dynamic domains</h2>
  </div>
  <div class="kg-grid kg-grid-4">
    <div class="kg-card"><h3>Platform engine</h3><p>Runtime kernel: module registry, auth, permissions, workflows, jobs, search, i18n and Postgres.</p></div>
    <div class="kg-card"><h3>Domain definition</h3><p><code>app.yaml</code> declares models, fields, relations, views, commands and workflows.</p></div>
    <div class="kg-card"><h3>Business data</h3><p>Postgres rows managed by the engine with CQRS commands, validation, history and ACL.</p></div>
    <div class="kg-card"><h3>Dynamic domain</h3><p>Domain revisions let apps and fields evolve at runtime from the CLI or plugins.</p></div>
  </div>
  <p class="kg-cta-row">
    <a class="hero-cta" href="#/platform">Explore the platform</a>
    <a class="kg-text-link" href="#/developers">Read the developer guide →</a>
  </p>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Built-in apps</p>
    <h2>Start with core operations, add domain products</h2>
    <p class="kg-lead">Identity, permissions, forms, automation, tasks, inventory, procurement, billing and more ship as apps on the same kernel.</p>
  </div>
  <div class="kg-grid kg-grid-3">
    <div class="kg-card"><h3>Identity &amp; Auth</h3><p>Users, organizations, companies, sites, projects, memberships, sessions and login.</p></div>
    <div class="kg-card"><h3>Permissions &amp; ACL</h3><p>Roles, policies, field-level masking and operation checks across every app.</p></div>
    <div class="kg-card"><h3>Forms</h3><p>Visual form designer, shareable customer links, calculations and public submissions.</p></div>
    <div class="kg-card"><h3>Automation &amp; Tasks</h3><p>Workflow editor, background jobs, approvals, escalation and task gates.</p></div>
    <div class="kg-card"><h3>Inventory &amp; Procurement</h3><p>Catalogs, purchase requests and approval-driven purchasing workflows.</p></div>
    <div class="kg-card"><h3>Website CMS &amp; Hosting</h3><p>Multi-site content API, WordPress-style content panel and uploaded web dist hosting.</p></div>
  </div>
  <p class="kg-cta-row"><a class="kg-text-link" href="#/apps">See all apps →</a></p>
</section>

<section class="kg-section kg-cta">
  <div>
    <p class="kg-eyebrow">Continuous improvement</p>
    <h2>Ship your next operational app on KaizenGo</h2>
    <p class="kg-lead">Start in minutes with the CLI, declarative specs and a shared shell that already knows how to log in, localize and authorize your users.</p>
  </div>
  <div class="kg-cta-row">
    <a class="hero-cta" href="#/developers">Start building</a>
    <a class="kg-text-link" href="#/blog">Read the blog</a>
  </div>
</section>
`

const kaizenPlatformHTML = `
<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Architecture</p>
    <h2>A modular host for operational software</h2>
    <p class="kg-lead">KaizenGo is an Enterprise Operations Platform (EOP): apps register themselves, share a React shell with login, and compose GraphQL from a spec. This page itself is served by the KaizenGo Website CMS app — content and all.</p>
  </div>
  <div class="kg-grid kg-grid-2">
    <div class="kg-card">
      <h3>Platform engine</h3>
      <p>The runtime kernel lives in <code>internal/runtime/engine</code>, <code>internal/host/module</code>, <code>internal/platform</code> and <code>internal/host/auth</code>. It provides model registries, CQRS, ACL, workflow, job scheduling, search, i18n and Postgres access.</p>
    </div>
    <div class="kg-card">
      <h3>Declarative domain definitions</h3>
      <p>Each app declares its models, fields, relations, indexes, queries, commands, views, menus, locales and security in <code>app.yaml</code>. The engine turns that into tables, GraphQL fields and SPA navigation.</p>
    </div>
    <div class="kg-card">
      <h3>Business data</h3>
      <p>Postgres rows are stored in per-app schemas and accessed through the engine. Commands are transactional, validation and hooks apply consistently, and record history is tracked automatically.</p>
    </div>
    <div class="kg-card">
      <h3>Dynamic domains</h3>
      <p>Domain revisions (<code>kaizengo.domain_revisions</code>) let apps and schemas evolve at runtime from the CLI, the Domain UI or external plugins without redeploying the host.</p>
    </div>
  </div>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Interfaces</p>
    <h2>GraphQL-first, with native clients and a plugin lane</h2>
  </div>
  <div class="kg-grid kg-grid-3">
    <div class="kg-card"><h3>Web SPA</h3><p>React + Vite shell with K components, theme tokens, keymap, command palette and in-web terminal. Views live in <code>apps/&lt;name&gt;/views</code>.</p></div>
    <div class="kg-card"><h3>GraphQL API</h3><p>Every app contributes fields to one schema. Auth is session-cookie or bearer token; ACL is enforced per operation and field.</p></div>
    <div class="kg-card"><h3>gRPC plugins</h3><p>External Go binaries run via hashicorp/go-plugin, contribute domain specs, hooks and handlers, and call platform services back through the host broker.</p></div>
  </div>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Platform capabilities</p>
    <h2>Everything operational apps need</h2>
  </div>
  <ul class="kg-checklist">
    <li><strong>Identity &amp; access:</strong> organizations, companies, sites, projects, memberships, roles and field-level policies.</li>
    <li><strong>Workflow &amp; tasks:</strong> declarative workflows, human gates, task steps, escalation, notifications and scheduled jobs.</li>
    <li><strong>Data &amp; history:</strong> CQRS, optimistic UI, atomic batch saves, per-record field history and domain migrations.</li>
    <li><strong>Localization:</strong> gettext <code>.po</code> catalogs, live locale switching and RTL support (English &amp; Persian).</li>
    <li><strong>Search:</strong> pluggable search backend with a Typesense driver and per-field indexing.</li>
    <li><strong>Developer tooling:</strong> <code>kaizengo</code> CLI, app generator, runtime <code>kaizen</code> CLI and language server for <code>app.yaml</code>.</li>
  </ul>
</section>
`

const kaizenAppsHTML = `
<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">App catalog</p>
    <h2>Apps that ship with the platform</h2>
    <p class="kg-lead">Compiled-in apps appear in App Manager. Install, upgrade or inspect them per database; platform apps auto-install on first boot.</p>
  </div>
  <div class="kg-grid kg-grid-3">
    <div class="kg-card"><h3>Home &amp; Shell</h3><p>Login gate, application launcher, command palette, notifications, task inbox and the shared design system.</p></div>
    <div class="kg-card"><h3>Identity</h3><p>Users, organizations, companies, sites, projects, memberships and placement switching.</p></div>
    <div class="kg-card"><h3>Auth</h3><p>Session login, bearer tokens, password flows and the current-user <code>me</code> query.</p></div>
    <div class="kg-card"><h3>Permissions</h3><p>RBAC service and Identity Access UI; roles, policies, ACL entries and field-level access rules.</p></div>
    <div class="kg-card"><h3>App Manager</h3><p>Install, upgrade and inspect compiled apps; resolve domain conflicts and data migrations per database.</p></div>
    <div class="kg-card"><h3>Settings</h3><p>Organization locale, default calendar, shell title and AI assistant configuration.</p></div>
    <div class="kg-card"><h3>Forms</h3><p>Interactive, multi-page question forms with calculations, public share links, customer uploads and response approval.</p></div>
    <div class="kg-card"><h3>Automation</h3><p>Visual workflow editor, background job definitions and run history with notifications.</p></div>
    <div class="kg-card"><h3>Task</h3><p>Reusable tasks — approvals, quality control, review, queries, reports — with gates, escalation and triggers.</p></div>
    <div class="kg-card"><h3>Inventory &amp; Procurement</h3><p>Product and service catalog, purchase requests, receipt drafts and approval-driven purchasing.</p></div>
    <div class="kg-card"><h3>Mines</h3><p>Mining exploration: boreholes, drilling reports, stops, samples, analysis batches, maps and catalogs.</p></div>
    <div class="kg-card"><h3>Maps &amp; Attachments</h3><p>Headless map attachment store shared across views: image overlays and normalized point layers.</p></div>
    <div class="kg-card"><h3>Billing</h3><p>Invoice drafts and billing records wired into operational workflows.</p></div>
    <div class="kg-card"><h3>Website CMS &amp; Hosting</h3><p>Spec-driven multi-site CMS with published-only content API, WordPress-style content panel and uploaded web dist hosting.</p></div>
    <div class="kg-card"><h3>AI Assistant</h3><p>Chat panel backed by the platform shell tool, with approval flows for shell mutations.</p></div>
    <div class="kg-card"><h3>Typesense Search</h3><p>Search driver app with per-model indexing configuration and a shell search bar addon.</p></div>
    <div class="kg-card"><h3>Audit</h3><p>Audit log of platform activity and mutations.</p></div>
    <div class="kg-card"><h3>HelloSpec</h3><p>Spec-driven demo app and ACL example showing models, computed fields, relations and views.</p></div>
  </div>
</section>
`

const kaizenDevelopersHTML = `
<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Developers</p>
    <h2>From zero to a running app in minutes</h2>
    <p class="kg-lead">Requirements: Go 1.22+, Node.js 20+ and npm. The shell and every app view hot-reload together during development.</p>
  </div>
  <div class="kg-grid kg-grid-2">
    <div class="kg-card">
      <h3>Quick start</h3>
      <pre class="kg-code"><code>cd internal/spa &amp;&amp; npm install &amp;&amp; cd -
make cli build
./bin/server
# open http://localhost:8080/  →  /app/home/home
# sign in: admin@kaizengo.local / changeme</code></pre>
      <p>Or run the hot-reload loop:</p>
      <pre class="kg-code"><code>make dev
# Go :8080 + Vite :5173/app/</code></pre>
    </div>
    <div class="kg-card">
      <h3>Create an app</h3>
      <pre class="kg-code"><code>make cli
./bin/kaizengo new-app myapp
make generate &amp;&amp; make dev</code></pre>
      <p>Views live in <code>apps/myapp/views/*.page.tsx</code>, and the app manifest lives in <code>apps/myapp/app.yaml</code>. Platform APIs are documented under <code>docs/</code>.</p>
      <pre class="kg-code"><code>kaizen query hellospec.greetings
kaizen run hellospec.postGreeting message="Hello"</code></pre>
    </div>
  </div>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Documentation</p>
    <h2>Guides and references</h2>
  </div>
  <div class="kg-grid kg-grid-3">
    <div class="kg-card"><h3>Architecture</h3><p>3+1 layers, GraphQL vs gRPC, CLI, dynamic domain revisions and release processes.</p><a class="kg-text-link" href="https://xerxesar.github.io/kaizengo/architecture.html">Read architecture →</a></div>
    <div class="kg-card"><h3>Tutorial</h3><p>Build your first Kaizen app: models, hooks, views, workflows and advanced topics.</p><a class="kg-text-link" href="https://xerxesar.github.io/kaizengo/tutorial/">Start tutorial →</a></div>
    <div class="kg-card"><h3>References</h3><p>Go SDK, React SPA internals, platform API, ACL, GraphQL, CLI and plugin contract.</p><a class="kg-text-link" href="https://xerxesar.github.io/kaizengo/">Browse docs →</a></div>
  </div>
</section>

<section class="kg-section">
  <div class="kg-section-head">
    <p class="kg-eyebrow">Extend the platform</p>
    <h2>Apps, plugins and tooling</h2>
  </div>
  <div class="kg-grid kg-grid-2">
    <div class="kg-card">
      <h3>App spec first</h3>
      <p>Start with <code>app.yaml</code> — models, fields, relations, views, menus, CQRS commands and security — then add Go hooks or React views only where the spec is not enough.</p>
    </div>
    <div class="kg-card">
      <h3>External Go apps</h3>
      <p>Plugins are separate Go binaries launched with <code>KaizenGo_PLUGINS</code>. They contribute domain definitions, hooks and handlers over gRPC while calling host services back through the broker.</p>
    </div>
    <div class="kg-card">
      <h3>Editor tooling</h3>
      <p>Language server for <code>app.yaml</code> navigation, diagnostics and completions — available for VS Code, Cursor and Zed.</p>
    </div>
    <div class="kg-card">
      <h3>Runtime CLI</h3>
      <p><code>kaizen</code> is a GraphQL client for the platform shell. Run queries and commands, manage domains and inspect app catalogs from the terminal or the in-web terminal.</p>
    </div>
  </div>
</section>
`

const articleIntroducingHTML = `
<p>KaizenGo is an <strong>Enterprise Operations Platform (EOP)</strong>: a single host that composes operational software from declarative app specs and a shared React shell. Over time it replaces the gaps that unrelated ERP, workflow and spreadsheet tools leave behind.</p>
<h2>Why another platform?</h2>
<p>Operational teams live across disconnected tools. Each product reinvents login, permissions, data validation, localization and approvals. KaizenGo makes those platform concerns shared infrastructure and lets each app describe its own domain.</p>
<ul>
  <li>Apps register themselves through a manifest and lifecycle.</li>
  <li>GraphQL is composed from specs instead of hand-written endpoint layers.</li>
  <li>The web shell handles navigation, keymap, theming and i18n once.</li>
  <li>External Go apps extend the platform over gRPC without forking the core.</li>
</ul>
<h2>Continuous improvement</h2>
<p>KaizenGo favors small, composable parts over a monolith: add apps without editing the kernel, evolve domains through revisioned specs, and keep business logic close to the data.</p>
`

const articleSpecsHTML = `
<p>Most internal tools start with a database schema, a CRUD API and a UI. In KaizenGo the starting point is <code>app.yaml</code>: one declarative file that the engine turns into tables, GraphQL fields, navigation, security and reusable views.</p>
<h2>What a spec gives you</h2>
<ul>
  <li>Models, fields, relations and indexes with validation.</li>
  <li>Queries and commands with operation-level and field-level ACL.</li>
  <li>Views and menus rendered by the shared React shell.</li>
  <li>Localization catalogs and automatic record history.</li>
</ul>
<p>Hooks and handlers in Go cover the places where business rules need code. Everything else stays declarative — which keeps apps small and makes domain evolution safe.</p>
`

const articleWebsiteHTML = `
<p>The Website CMS ships as another KaizenGo app. A site record, pages, structured content entries, published snapshots and redirects live in the platform database — the same engine, ACL and API layer as every other app.</p>
<h2>Bring your own frontend</h2>
<p>Staff manage content in a WordPress-style panel inside KaizenGo: dashboard, pages, entries, content types and publishing. Developers build any frontend — a static Next.js export, Vite SPA or plain HTML — and upload the built dist as a zip. The platform serves it on its own port at <code>/s/&lt;siteSlug&gt;/</code>.</p>
<h2>A published-only content API</h2>
<p>Custom frontends read published content from <code>/api/website/public/...</code>. Drafts never leave the admin surface, and each site is independent: one site can be a product marketing site, another an internal knowledge base, another a docs portal.</p>
`

const articleWorkflowHTML = `
<p>Operations run on approvals, reviews and hand-offs. KaizenGo's workflow and task apps let you model those gates declaratively, attach them to any record, and route notifications to roles or named users.</p>
<h2>Human gates and scheduled work</h2>
<p>Workflows can wait for approvals, pause on task steps, escalate after a configured delay and trigger scheduled jobs. Purchase requests, quality checks and custom domain objects all use the same engine.</p>
<p>Because workflow definitions are part of the domain spec, they are revisioned and migrate with the app — no separate automation server to operate.</p>
`

// seedStarterSite ensures the KaizenGo marketing site exists for the admin org.
// It seeds pages and published snapshots consumed by the demo website
// (~/Projects/kaizengo-websites/demo).
func seedStarterSite(host *module.Host, events *engine.EventsSetup) error {
	ctx := engine.WithInternal(context.Background())

	identity, err := engine.ModelsFromHost(host, "identity")
	if err != nil {
		log.Printf("website: identity models unavailable, skipping site seed: %v", err)
		return nil
	}

	adminEmail := strings.ToLower(strings.TrimSpace(os.Getenv("KaizenGo_ADMIN_EMAIL")))
	if adminEmail == "" {
		adminEmail = "admin@kaizengo.local"
	}

	users, err := identity.ListAll(ctx, "user")
	if err != nil {
		log.Printf("website: cannot list users for seed: %v", err)
		return nil
	}

	orgID, authorID := "", ""
	for _, u := range users {
		if strings.EqualFold(recString(u, "email"), adminEmail) {
			orgID, authorID = recString(u, "orgId"), recString(u, "id")
			break
		}
	}
	if orgID == "" {
		log.Printf("website: admin user %s not found, skipping site seed", adminEmail)
		return nil
	}

	models := events.Models

	// Ensure the KaizenGo site exists even if other sites were already created.
	if existing, err := models.FindBy(ctx, "site", "slug", "kaizengo"); err == nil && existing != nil {
		return nil
	}

	theme, _ := json.Marshal(map[string]any{
		"primaryColor":    "#342c18",
		"primaryHover":    "#4a3f24",
		"backgroundColor": "#f3ead6",
		"textColor":       "#241e14",
		"textMuted":       "#5e5344",
		"surfaceColor":    "#faf6ec",
		"borderColor":     "#e0d3b8",
		"borderRadius":    10,
		"fontFamily":      "\"IBM Plex Sans\", system-ui, -apple-system, sans-serif",
		"displayFont":     "\"Source Serif 4\", \"Iowan Old Style\", Georgia, serif",
		"maxWidth":        "76rem",
		"footerText":      `<span>KaizenGo — Enterprise Operations Platform</span>`,
	})
	seoDefaults, _ := json.Marshal(map[string]any{
		"titleTemplate": "%s | KaizenGo",
		"description":   "KaizenGo is a modular Enterprise Operations Platform: spec-driven apps, a shared React shell and a GraphQL API.",
	})

	site, err := models.Create(ctx, orgID, authorID, "site", map[string]any{
		"name":          "KaizenGo",
		"slug":          "kaizengo",
		"title":         "KaizenGo",
		"description":   "Enterprise Operations Platform — modular apps, shared shell, GraphQL from a spec.",
		"logo":          "/static/icon.png",
		"favicon":       "/favicon.ico",
		"defaultLocale": "en",
		"locales":       `["en"]`,
		"active":        true,
		"theme":         string(theme),
		"seoDefaults":   string(seoDefaults),
	})
	if err != nil {
		return err
	}

	siteID := recString(site, "id")

	type seedPageDef struct {
		slug     string
		title    string
		excerpt  string
		layout   string
		category string
		tags     []string
	}

	pages := []seedPageDef{
		{
			slug:    "home",
			title:   "Home",
			excerpt: "KaizenGo — Enterprise Operations Platform",
			layout: layoutJSON(
				seedBlock{Type: "Hero", Props: map[string]any{
					"title":    "Enterprise Operations Platform",
					"subtitle": "One modular platform for integrated operational software — identity, permissions, forms, workflows, tasks, inventory, mining and more.",
					"ctaText":  "Explore the platform",
					"ctaLink":  "#/platform",
				}},
				seedBlock{Type: "RichText", Props: map[string]any{"html": kaizenHomeHTML}},
			),
		},
		{
			slug:    "platform",
			title:   "Platform",
			excerpt: "Architecture, capabilities and interfaces of the KaizenGo platform.",
			layout: layoutJSON(
				seedBlock{Type: "Heading", Props: map[string]any{
					"title":    "Platform",
					"subtitle": "A modular host for operational software",
					"level":    "h1",
				}},
				seedBlock{Type: "RichText", Props: map[string]any{"html": kaizenPlatformHTML}},
			),
		},
		{
			slug:    "apps",
			title:   "Apps",
			excerpt: "Built-in KaizenGo applications: identity, permissions, forms, automation, tasks, inventory, mining, billing and the website CMS.",
			layout: layoutJSON(
				seedBlock{Type: "Heading", Props: map[string]any{
					"title":    "Apps",
					"subtitle": "Domain applications that run on the same engine and shell",
					"level":    "h1",
				}},
				seedBlock{Type: "RichText", Props: map[string]any{"html": kaizenAppsHTML}},
			),
		},
		{
			slug:    "developers",
			title:   "Developers",
			excerpt: "Quick start, app creation, CLI, plugins and documentation for KaizenGo developers.",
			layout: layoutJSON(
				seedBlock{Type: "Heading", Props: map[string]any{
					"title":    "Developers",
					"subtitle": "Build apps on the KaizenGo platform",
					"level":    "h1",
				}},
				seedBlock{Type: "RichText", Props: map[string]any{"html": kaizenDevelopersHTML}},
			),
		},
	}

	// Create starter categories and tags for the site.
	categoryIDs := map[string]string{}
	for _, cat := range []struct {
		name, slug, description string
	}{
		{"News", "news", "Product news and announcements"},
		{"Guides", "guides", "How-to guides and deep dives"},
		{"Engineering", "engineering", "Architecture and developer notes"},
	} {
		rec, err := models.Create(ctx, orgID, authorID, "category", map[string]any{
			"siteId":      siteID,
			"name":        cat.name,
			"slug":        cat.slug,
			"description": cat.description,
			"active":      true,
		})
		if err == nil {
			categoryIDs[cat.slug] = recString(rec, "id")
		}
	}
	tagIDs := map[string]string{}
	for _, tg := range []struct {
		name, slug string
	}{
		{"KaizenGo", "kaizengo"},
		{"Go", "go"},
		{"React", "react"},
		{"GraphQL", "graphql"},
		{"Workflow", "workflow"},
		{"Website CMS", "website-cms"},
	} {
		rec, err := models.Create(ctx, orgID, authorID, "tag", map[string]any{
			"siteId": siteID,
			"name":   tg.name,
			"slug":   tg.slug,
			"active": true,
		})
		if err == nil {
			tagIDs[tg.slug] = recString(rec, "id")
		}
	}

	seedPublish := func(kind, id string) {
		if id == "" {
			return
		}
		c := engine.HandlerCtx{
			Context: ctx,
			OrgID:   orgID,
			UserID:  authorID,
			Models:  models,
			Host:    host,
		}
		if _, err := publishContent(c, map[string]any{"id": id, "kind": kind}); err != nil {
			log.Printf("website: seeding publish %s %s failed: %v", kind, id, err)
		}
	}

	for _, def := range pages {
		rec, err := models.Create(ctx, orgID, authorID, "page", map[string]any{
			"siteId":  siteID,
			"title":   def.title,
			"slug":    def.slug,
			"locale":  "en",
			"layout":  def.layout,
			"excerpt": def.excerpt,
			"status":  "draft",
		})
		if err != nil {
			log.Printf("website: seeding page %s failed: %v", def.slug, err)
			continue
		}
		seedPublish("page", recString(rec, "id"))
	}

	articleType, err := models.Create(ctx, orgID, authorID, "content_type", map[string]any{
		"name":        "article",
		"title":       "Article",
		"description": "Blog posts, news and documentation",
		"schema":      `{"fields":[{"name":"title","type":"string","required":true},{"name":"slug","type":"string","required":true},{"name":"body","type":"richtext"}]}`,
		"active":      true,
	})
	if err != nil {
		log.Printf("website: seeding content type failed: %v", err)
		return nil
	}

	articles := []seedPageDef{
		{
			slug:     "introducing-kaizengo",
			title:    "Introducing KaizenGo",
			excerpt:  "An Enterprise Operations Platform built from modular apps, a shared shell and one GraphQL API.",
			layout:   articleIntroducingHTML,
			category: "news",
			tags:     []string{"kaizengo", "go", "react"},
		},
		{
			slug:     "spec-driven-apps",
			title:    "Why spec-driven apps?",
			excerpt:  "Declare models, views, ACL and commands in app.yaml — and let the engine do the rest.",
			layout:   articleSpecsHTML,
			category: "engineering",
			tags:     []string{"kaizengo", "go"},
		},
		{
			slug:     "multi-site-website-cms",
			title:    "Built-in multi-site website hosting",
			excerpt:  "How the Website CMS app combines a WordPress-style content panel, a published-only API and uploaded dist hosting.",
			layout:   articleWebsiteHTML,
			category: "guides",
			tags:     []string{"website-cms", "react"},
		},
		{
			slug:     "workflow-and-tasks",
			title:    "Approvals, tasks and scheduled work",
			excerpt:  "Human gates, escalation and background jobs as declarative platform capabilities.",
			layout:   articleWorkflowHTML,
			category: "guides",
			tags:     []string{"workflow", "kaizengo"},
		},
	}

	for _, def := range articles {
		data := entryData(def.layout)
		catIDs := []string{}
		if id := categoryIDs[def.category]; id != "" {
			catIDs = append(catIDs, id)
		}
		tagIDList := []string{}
		for _, slug := range def.tags {
			if id := tagIDs[slug]; id != "" {
				tagIDList = append(tagIDList, id)
			}
		}
		rec, err := models.Create(ctx, orgID, authorID, "content_entry", map[string]any{
			"siteId":      siteID,
			"typeId":      recString(articleType, "id"),
			"locale":      "en",
			"slug":        def.slug,
			"title":       def.title,
			"excerpt":     def.excerpt,
			"data":        data,
			"categoryIds": catIDs,
			"tagIds":      tagIDList,
			"featured":    def.slug == "introducing-kaizengo",
			"status":      "draft",
		})
		if err != nil {
			log.Printf("website: seeding article %s failed: %v", def.slug, err)
			continue
		}
		seedPublish("entry", recString(rec, "id"))
	}

	log.Printf("website: seeded KaizenGo site %s for org %s", siteID, orgID)
	return nil
}
