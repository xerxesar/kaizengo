# Documentation workspace

Repo-facing notes for maintaining the KaizenGo documentation. The public site home is [`index.md`](index.md), and the navigation is defined in [`zensical.toml`](../zensical.toml).

## Structure

| Folder | Contents |
|--------|----------|
| `docs/getting-started/` | Installation, running the platform, dev workflow |
| `docs/tutorial/` | Step-by-step first app tutorial |
| `docs/guides/` | Architecture, lifecycles, app system, platform APIs, domains/revisions, Go SDK, React SPA, contracts (auth, ACL, GraphQL, CLI, workflows/jobs, gRPC, capabilities) |
| `docs/apps/` | App catalog (`index.md`) and per-app guides |
| `docs/operations/` | Release bundle, databases, website hosting |
| `docs/reference/` | Internals, environment variables, app checklist |
| `docs/roadmap/` | Extension platform roadmap |
| `docs/assets/` | Vendored fonts, icons, Mermaid, and asset notes |

Legacy paths (`architecture.md`, `forms.md`, `platform.md`, `internals/index.md`, `development/*`, etc.) are kept as small redirect stubs when a page moved, so old links still resolve to the new page. `/apps/` is served by `apps/index.md` (the old `docs/apps.md` file was removed to avoid a duplicate URL).

## Build and validate

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-docs.txt

make docs-build   # build the site with Zensical
make docs-check   # verify nav entries and relative links/anchors
make docs         # serve at http://localhost:8000
```

Fonts and Mermaid are **vendored under `docs/`** (no Google Fonts or unpkg at runtime). See [`assets/README.md`](assets/README.md). Mermaid is injected early via [`overrides/main.html`](overrides/main.html).

## Navigation and maintenance rules

The full guideline is **[Documentation guidelines](guides/documentation.md)**. Short version:

- Add every new site page to the `nav` array in `zensical.toml`; redirect stubs are intentionally excluded.
- Keep app guides under `docs/apps/<app>.md` and update `docs/apps/index.md` when routes, models, or `autoInstall` change.
- Keep global env vars in `docs/reference/environment.md`; app-specific examples link there instead of duplicating tables.
- Keep cross-app workflow/task/job concepts in `docs/guides/workflows-jobs.md` and app UI/API details in the app guide.
- Update docs in the same change when you alter `app.yaml`, routes, env vars, install defaults, workflows, or the API surface.
- Verify all names/routes/commands against code; do not invent APIs or revive removed concepts.
- Moved pages leave a `<!-- legacy redirect stub -->` stub outside nav unless the URL is unchanged (`/apps/`).
- `make docs-check` runs `scripts/check_docs.py`: it checks nav completeness/duplicates, relative Markdown links, heading anchors, and page H1s.
