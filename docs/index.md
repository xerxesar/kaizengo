# KaizenGo

KaizenGo is a modular host for operational software: apps register themselves, share a React shell with login, and compose GraphQL from a spec. Domains can also be defined at runtime from the CLI or by external Go apps — see [Architecture](guides/architecture.md).

This site is the developer documentation. Start with the tutorial if you want to ship an app, or jump straight to [Apps](apps/index.md) if you are looking for a bundled feature.

[Develop a Kaizen app](tutorial/index.md){ .md-button .md-button--primary }
[Install locally](getting-started/installation.md){ .md-button }

## How apps fit together

```text
apps/<name>/
  app.yaml       # models, menus, locales
  module.go      # engine.New(...) — one-liner for spec apps
  models/        # optional per-model spec.yaml + hooks
  views/         # <Name>.page.tsx in the core shell
  migrations/    # Postgres tables for the app's models
```

The engine turns `app.yaml` into model CRUD, GraphQL, nav, and [ACL checks](guides/acl.md). You write YAML first; Go and React only where the spec is not enough ([advanced tutorial](tutorial/advanced/index.md)).

## Docs map

| Section | Purpose |
|---------|---------|
| [Getting Started](getting-started/installation.md) | [Install](getting-started/installation.md), [run the platform](getting-started/run-the-platform.md), [daily dev workflow](getting-started/dev-workflow.md) |
| [Tutorial](tutorial/index.md) | Build a first app on the spec path: app anatomy, Todo app, hooks, advanced services/pages |
| [Guides](guides/apps-system.md) | [Architecture](guides/architecture.md), [lifecycles](guides/lifecycles.md), [apps system](guides/apps-system.md), [platform APIs](guides/platform-apis.md), [domains & revisions](guides/domains-revisions.md), [Go SDK](guides/go-sdk.md), [React SPA](guides/react-spa.md), [documentation guidelines](guides/documentation.md) |
| Platform contracts | [Auth](guides/auth.md), [ACL](guides/acl.md), [capabilities](guides/capabilities.md), [GraphQL](guides/graphql.md), [CLI](guides/cli.md), [workflows & jobs](guides/workflows-jobs.md), [external Go apps](guides/grpc-plugins.md) |
| [Apps](apps/index.md) | Catalog and per-app guides: [Forms](apps/forms.md), [Website](apps/website.md), [Mines](apps/mines.md), [Automation](apps/automation.md), [Duties](apps/duties.md), [Purchasing](apps/procure.md), [Inventory](apps/inventory.md), [Billing](apps/billing.md), [AI](apps/ai.md), [Maps](apps/maps.md), [Typesense](apps/typesense.md), [Audit](apps/audit.md) |
| [Operations](operations/release.md) | [Release bundle](operations/release.md), [databases & backups](operations/databases.md), [website hosting](operations/website-hosting.md) |
| [Reference](reference/internals.md) | [Internals](reference/internals.md), [environment variables](reference/environment.md), [app checklist](reference/app-checklist.md) |
| [Roadmap](roadmap/extension-platform.md) | Cross-app extension platform plan and status |

## Preview this site

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-docs.txt
make docs
```

Then open [http://localhost:8000](http://localhost:8000). Pushes to `main` publish the site to [GitHub Pages](https://xerxesar.github.io/kaizengo/).

Validate links and navigation before committing:

```bash
make docs-build
make docs-check
```
