# Documentation — AI agent rules

Canonical human guide: `docs/guides/documentation.md`. Repo docs workspace: `docs/README.md`.

## When to update docs
- Update docs in the same change whenever you modify `app.yaml`, routes, public GraphQL fields, env vars, install/autoInstall behavior, workflows/jobs, build/deploy commands, or public K/UI APIs.
- Keep edits scoped to the task; do not rewrite unrelated docs.

## Where to put content
- New app guide: `docs/apps/<app-code-name>.md`, add a row to `docs/apps/index.md`, and link it in `zensical.toml` under **Apps**.
- Cross-app concepts: `docs/guides/`.
- Deploy/backup/nginx runbooks: `docs/operations/`.
- Host internals/reference: `docs/reference/`.
- Env vars: add to `docs/reference/environment.md` only; link from app/guide pages instead of repeating tables.
- Roadmap/future plans: `docs/roadmap/` with an explicit status banner.
- Repo maintenance notes: `docs/README.md` (not a site page).

## Accuracy and structure
- Verify claims against `apps/**/app.yaml`, Go/TS source, `Makefile`, or tests before writing. Never invent apps, commands, fields, routes, env vars, or defaults.
- Use the code app name/prefix in GraphQL and paths (`procurePurchaseRequests`, `/app/procure`), not just display titles.
- Write one canonical page per topic; link to it rather than duplicating tables/explanations.
- Use one `# Title`, concise intro, lowercase kebab-case filenames, relative `.md` links with anchors, and fenced code blocks with a language tag.
- Label real legacy names (`--event-sourced`, `SetupEvents`) as legacy; do not revive removed concepts (event store, Mongo projections, Solid, `packages/sdk-*`).
- Do not leave stale `docs/...` paths in prose or links.

## Nav and moved pages
- Add every new site page to `nav` in `zensical.toml`; never add legacy stubs to nav.
- When moving/renaming a page, update inbound links and nav, and leave a legacy redirect stub at the old path with the marker `<!-- legacy redirect stub -->` unless the old path shares the same URL as the new page (e.g. `/apps/`).
- Do not keep duplicate source files that produce the same URL.

## Verify before finishing
Run:
```bash
make docs-check
make docs-build
git diff --check
```
`make docs-check` (`scripts/check_docs.py`) checks nav completeness/duplicates/stubs, page H1s, relative links, and heading anchors. Fix failures instead of bypassing the script.
