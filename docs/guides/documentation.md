# Documentation guidelines

How KaizenGo documentation is organized, written, validated, and kept in sync with the code. This page is the canonical guide for humans and AI agents working in this repository.

Related: [`docs/README.md`](../README.md) (workspace notes), [`reference/app-checklist.md`](../reference/app-checklist.md), [`apps/index.md`](../apps/index.md).

## Principles

1. **Code is the source of truth.** Verify routes, GraphQL names, models, env vars, commands, and defaults against `app.yaml`, Go/TS source, or `Makefile` before documenting them. Do not invent an app, command, field, or env var.
2. **Write once, link everywhere.** Keep canonical facts in one page:
   - env vars → [`reference/environment.md`](../reference/environment.md)
   - app catalog → [`apps/index.md`](../apps/index.md)
   - app package lifecycle/install/uninstall → [`guides/apps-system.md`](apps-system.md)
   - workflow/job engine concepts → [`guides/workflows-jobs.md`](workflows-jobs.md)
   - domain tip/rebase/migrate concepts → [`guides/architecture.md`](architecture.md) + [`guides/domains-revisions.md`](domains-revisions.md)
   - website CMS/API/seed → [`apps/website.md`](../apps/website.md)
   - website serving/nginx/root-domain deployment → [`operations/website-hosting.md`](../operations/website-hosting.md)
3. **Document the current state, label the legacy.** Keep old compatibility names only when they are real (for example `--event-sourced` or `SetupEvents`) and say they are legacy. Do not repeat removed concepts such as an event store or Mongo projections.
4. **Update docs in the same change.** Any PR that changes `app.yaml`, routes, public GraphQL fields, env vars, install defaults, workflows/jobs, or build/deploy commands must update the matching docs and the app catalog if needed.
5. **Prefer terse, concrete examples.** Use real paths, commands, and snippets from the repo; avoid aspirational APIs. Mark roadmap items explicitly under `roadmap/`.

## Information architecture

| Folder | Use for | Canonical examples |
|---|---|---|
| `docs/getting-started/` | First-run install, local environment, dev commands | `installation.md`, `run-the-platform.md`, `dev-workflow.md` |
| `docs/tutorial/` | Step-by-step learning path | Todo app, hooks, advanced services/pages |
| `docs/guides/` | Cross-app platform concepts and contracts | architecture, lifecycles, apps system, platform APIs, domains/revisions, Go SDK, React SPA, auth, ACL, capabilities, GraphQL, CLI, workflows/jobs, gRPC |
| `docs/apps/` | App catalog (`index.md`) and one guide per app/addon | forms, website, mines, automation, duties, calendar, procure, inventory, billing, ai, maps, typesense, audit |
| `docs/operations/` | Deploying, persistence, hosting runbooks | release bundle, databases/backups, website hosting |
| `docs/reference/` | Lookup material and host internals | internals, environment variables, app checklist |
| `docs/roadmap/` | Plans with explicit status | extension platform plan |

### Where does new content go?

| Content | Location |
|---|---|
| User-facing app screens, models, commands, APIs, permissions | `docs/apps/<app>.md` + row in `docs/apps/index.md` |
| Cross-app engine concepts used by multiple apps | `docs/guides/<topic>.md` |
| Production deploy/backup/nginx runbook | `docs/operations/<topic>.md` |
| Env var | One row/table in `docs/reference/environment.md`; link from the app/guide |
| New `make` target or local command | `getting-started/dev-workflow.md` or `operations/release.md` |
| Roadmap or future design | `docs/roadmap/` with a status banner and checkboxes |
| Short repo-maintenance note | `docs/README.md` (not a site page) |

## Page conventions

- Use a single `# Title` at the top, short intro, then descriptive `##` sections.
- File names are lowercase kebab-case (`workflows-jobs.md`, `website-hosting.md`). App guides are `apps/<app-name>.md` (using the code app name, e.g. `procure.md`).
- Use relative Markdown links with `.md` paths and anchors, for example `[ACL](acl.md)` or `[enable/disable](../guides/apps-system.md#enable-disable-install)`. Do not link to old moved paths when a canonical path exists.
- Prefer code fences with language tags (`bash`, `yaml`, `graphql`, `go`, `tsx`, `text`, `nginx`). Examples must be valid against current code.
- Avoid duplicating long tables between pages; link to the canonical page instead. Short "Related" lists at the bottom are encouraged.
- Keep `zensical.toml` nav in sync with new pages. Nav labels should match page titles closely.
- Do not add hidden internal notes to public pages; put them in `docs/README.md` or code comments.

### App guide template

Every app guide under `docs/apps/` should cover the relevant pieces:

1. **Purpose and manifest facts** — app name, route, `autoInstall`, dependencies/capabilities.
2. **Screens/routes** — menu path, custom pages, main user flows.
3. **Models** — key fields, enums/lifecycles, external relations.
4. **Commands/queries/APIs** — CQRS GraphQL names, HTTP endpoints, public tokens.
5. **Behavior** — workflows, jobs, escalation, gates, permissions, locales.
6. **Related** — catalog, engine guide, dependent apps.

Omit sections that do not apply, but keep names and examples accurate. Add an `apps/index.md` row linking the guide and update the catalog's "Choosing an app guide" table when it helps discovery.

## Moving and renaming pages

1. Update all inbound links (run `make docs-check`).
2. Update `zensical.toml` nav to the new path.
3. Leave a small legacy redirect stub at the old path when that path may be linked externally, using the first-line marker `<!-- legacy redirect stub -->` and a link to the new page. Do not put stubs in nav. Example stub format: [`docs/README.md`](../README.md).
4. Do not keep two canonical source files that produce the same URL (for example `apps.md` and `apps/index.md`); `/apps/` is served by `apps/index.md`.

## Validation

Run before committing docs changes:

```bash
make docs-check    # python3 scripts/check_docs.py
make docs-build    # .venv/bin/zensical build or zensical build
git diff --check  # whitespace errors
```

`make docs-check` verifies:

- every `zensical.toml` nav file exists and has no duplicates;
- every non-stub, non-workspace Markdown file under `docs/` is in nav;
- every relative link points to an existing file;
- anchor links match a heading slug on the target page (code fences and inline code are skipped).

CI runs the same check and `zensical build --clean` in `.github/workflows/docs.yml`.

## AI-agent rule summary

When editing code or docs:

- Check `docs/guides/` and `docs/reference/` first, then read the specific app guide/code you are changing.
- If you change behavior or public surface, update the canonical doc, app guide/index, `reference/environment.md` (if env-related), and nav (if a page is added/moved) in the same change.
- Do not add duplicate env tables or duplicate workflow/domain explanations; link to the canonical page.
- Do not invent content; when unsure, inspect `apps/<name>/app.yaml`, module/route code, or run tests.
- Keep docs edits scoped to the task; avoid broad unsolicited rewrites of unrelated docs.
- Finish with `make docs-check`, `make docs-build`, and `git diff --check`.

The short agent-facing copy lives in `.opencode/instructions/documentation.md` (loaded by OpenCode via `.opencode/opencode.json`), `.cursor/rules/documentation.mdc`, and `AGENTS.md`.
