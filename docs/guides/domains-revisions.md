# Domains, revisions, and UI testing

Every app's domain is a git-like **tip revision** — a full effective spec snapshot stored in `kaizengo.domain_revisions` and hot-mounted by the engine. Runtime edits append tips; app code changes trigger a three-way rebase; stored-field changes pass through a data-migration gate. Concepts and the full pipeline live in [Architecture — one domain pipeline](architecture.md#one-domain-pipeline-tip-revisions-git-like) and [Lifecycles — domain lifecycle](lifecycles.md#domain-lifecycle). The `domain` CLI is documented in the [CLI guide](cli.md).

This page is the hands-on checklist for an app's page in **App Manager** (tip-vs-code conflicts + data migrate). Use a disposable DB or `hellospec` tip you can revert.

## Setup

1. `make dev` (or restart after pulling these changes).
2. Sign in: `admin@kaizengo.local` / `changeme`.
3. Open the SPA (`http://localhost:5173/app/home/home` or `http://localhost:8080/`).
4. Open **App Manager** (`/app/appman/apps`) and click an app. Conflicts, version history, and data migration are on that page (`/app/appman/apps/<name>`).

Native CLI (optional):

```bash
bin/kaizen login --email admin@kaizengo.local   # password: changeme
bin/kaizen domain list
bin/kaizen domain show hellospec
```

---

## Scenario A — Data migrate (guided + advanced)

**Goal:** Tip change that touches stored fields must go through migrate UI (or `--migrate-pre` / `--migrate` / `--no-migrate`).

### A1. Trigger migrate from the web terminal

1. Open the terminal (`Alt+T`).
2. Ensure hellospec has a string field you can rename later, e.g.:

   ```text
   domain add-field hellospec.greeting scratch string --no-migrate
   ```

3. Rename it (default migrate-pre RENAME):

   ```text
   domain set-field hellospec.greeting scratch string --name scratch2
   ```

   - If the column already exists and rename succeeds, you’re done for this step.
   - To **force** the migrate gate without default pre-SQL, apply a tip that adds a new stored field **without** migrate flags (edit tip YAML and `domain apply`, or `add-field` without `--no-migrate` on a fresh name).

4. When migrate is required, the terminal should:
   - Print `migration required — open the app in App Manager…`
   - Navigate to `/app/appman/apps/<name>/migrate`
   - Server stashes the proposal (`platformDomainMigratePending`); sessionStorage also carries it for SPA handoff

5. On the app page, **Data migration**:
   - Confirm the proposed domain document is filled automatically (from session or server pending).
   - Hints show in a table (path, what changed, suggested SQL, guided action). Click **Analyze migration needs** only if you edited the document.
   - For each hint, try guided actions: **Rename (pre)**, **Backfill (post)**, **Skip**, **Custom SQL**.
   - Proposed tip YAML stays under the table. Open **Show advanced SQL** and check pre/post textareas update.
   - **Apply with migration**, or **Apply without migration** for a dry acceptance of empty columns.

6. Verify: `domain show hellospec` has the new field names; list/form still load.

### A2. Migrate without terminal navigation

1. After a CLI/terminal migrate gate (even from native `kaizen`), open the app in App Manager.
2. If `migratePending`, **Data migration** loads the stashed proposed document and hints.
3. Or paste a full tip YAML that adds/renames a field vs the current tip, then Analyze → pick guided/custom → Apply.

### A3. CLI-only migrate (control case)

```text
domain add-field hellospec.greeting demo string --migrate="UPDATE greetings SET demo = 'x' WHERE demo IS NULL OR demo = '';"
# or
domain set-field hellospec.greeting demo string --name demo2
# default migrate-pre: ALTER TABLE greetings RENAME COLUMN "demo" TO "demo2";
```

---

## Scenario B — Domain conflicts (three-way rebase)

**Goal:** Tip and compiled `app.yaml` both change the same path → `rebaseStatus=conflict` → resolve in UI.

Conflicts appear after an upgrade when tip diverged from code. To **simulate** without a full platform upgrade:

### B1. Create a tip-only edit, then diverge code (dev)

1. Note current tip: `domain show hellospec` (or the app page **Version history**).
2. Change something **only on the tip** that also exists in `apps/hellospec/app.yaml`, e.g. a view label via CLI:

   ```text
   domain set-view hellospec GreetingList -ted
   # or paste a heredoc / use :wq in the web vim editor
   domain show-view hellospec GreetingList
   ```

3. Change the **same view** (or title/summary) in `apps/hellospec/app.yaml` differently (e.g. change `defaultView` or a column).
4. Restart the server (`make dev` / rebuild) so boot three-way-merges tip vs new code.
5. Check:

   ```text
   domain list
   domain conflicts hellospec
   ```

   Expect `rebaseStatus=conflict` and one or more paths.

6. Open **App Manager**, click the app (or **Resolve**), and land on its page. A clean version bump is already stamped at startup; a conflict stays unstamped until each path is chosen. A failing `domain rebase hellospec` from the terminal opens that page.
7. On the app page, **Conflicts**:
   - Paths are grouped (workflows, models, fields, menus, security, other). Select one in the tree or the table.
   - The selected path shows ancestor, tip, and code. Lines that differ between tip and code are highlighted. A single-line side, including `(removed)`, stays one row.
   - The table lists path, choice, and a one-line tip-vs-code summary. Unresolved paths stay marked until you choose tip or code.
   - **Apply** stays disabled until every path has a side, then clears conflicts and appends a `source=rebase` tip.
8. Alternate: **Take code on all** (`--force` equivalent).

9. Confirm: `domain list` shows no conflict; app menus/views match your choices.

### B2. CLI conflict control case

```text
domain conflicts hellospec
domain rebase hellospec --dry-run
domain rebase hellospec --force
```

---

## Scenario C — Terminal → App Manager handoff

| Trigger | Expected |
|---------|----------|
| Domain apply/helper returns migrate required | Navigate to `/app/appman/apps/<name>/migrate`; document + hints filled from session and/or `platformDomainMigratePending` |
| Rebase / conflict message | Navigate to `/app/appman/apps/<name>/conflicts` |
| Happy path apply | Stay in terminal; pending migrate cleared |

SPA handoff: `sessionStorage` key `kaizengo:domains.pending` (cleared when the app page loads it). Server stash: in-memory until a successful apply/`--no-migrate` (survives opening the app page after the native CLI).

---

## Scenario D — Smoke checklist

- [ ] Settings has no Domains screen
- [ ] App page overview shows version, installed label, and rebase status
- [ ] Conflicts empty state when no pending conflicts
- [ ] Data migration shows an empty hint table until Analyze or a proposed document
- [ ] `domain history hellospec` shows new revisions after UI apply/rebase
- [ ] Escape hatch: `domain revert hellospec <N>` if a test tip is bad

---

## Reset / cleanup tips

```text
domain history hellospec
domain show hellospec --rev N
domain revert hellospec N --dry-run
domain revert hellospec N
```

Soft-clear tip (compiled remounts from code): `domain delete hellospec --dry-run` then without `--dry-run` if you intend that.

For DB columns left behind after soft removes: `domain remove-field … --force` or manual SQL in migrate-pre/post.

---

## Related docs

- [CLI — domain](cli.md) (heredoc, `--migrate-pre` / `--migrate`, rebase)
- [Architecture — domain layers](architecture.md)
- [Lifecycles — domain lifecycle](lifecycles.md#domain-lifecycle)
