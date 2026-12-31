# Release bundle and deployment

`make release` builds the server and SPA, then stages a relocatable directory and tarball under `bin/release/`.

## Bundle layout

```text
bin/release/current/
  server
  run.sh               # loads .env (or .env.example) and execs ./server
  .env.example         # template keys + comments; copy to .env and edit
  .kaizengo-example/   # ai.json template; copy to .kaizengo/ai.json if needed
  internal/spa/dist/   # React shell + all compiled app views
  static/              # icons, CSS
  apps/*/              # app.yaml, fragments, locale/*.po, migrations/*.sql, views/*.page.tsx
```

## Deploy the tarball

```bash
make release
tar -xzf bin/release/kaizengo-*.tar.gz -C /opt
cd /opt/kaizengo-<version>-<os>_<arch>
cp .env.example .env       # optional: customize deployment config
./run.sh
```

`run.sh` changes to the bundle directory, sources `.env` when present (falling back to `.env.example`), and execs `./server`. The binary reads the SPA, static assets, and `apps/` specs relative to CWD, and writes `.kaizengo/databases.json` there (override with `KaizenGo_DATABASES_CONFIG`).

- `.kaizengo-example/ai.json` is a template whose empty fields fall back to `KaizenGo_AI_*` in `.env`; copy it to `.kaizengo/ai.json` if you prefer a file template.
- `databases.json` and `search.json` are created/updated by the running server.
- Set `ADDR` for the listen address and `KaizenGo_APPS` to limit loaded apps.
- External gRPC plugins are separate binaries configured via `KaizenGo_PLUGINS`.
- Website dist uploads live under `WEBSITE_DIST_DIR` (default `.kaizengo/website/dist/...`).

See the [Environment reference](../reference/environment.md) for all variables.

## Docker Compose

To run the bundle via Docker Compose (Postgres + Typesense + server):

```bash
make release
docker compose --profile release up -d --build
# http://localhost:8080/
```

The `kaizengo` service is behind the `release` profile, so plain `docker compose up -d postgres` / `make db-up` is unchanged. It mounts a named volume for `/app/.kaizengo` so the database catalog persists across container restarts.

## Selecting apps

```bash
KaizenGo_APPS=home,identity,auth,permissions,appman ./bin/server
# empty = installed apps + autoInstall (home, identity, auth, permissions, appman, settings, automation, duties, calendar, forms, website, …)
```

For a usable shell with login, always include at least `home`, `identity`, and `auth` (add `permissions` for RBAC-gated fields). See [Apps system](../guides/apps-system.md#enable-disable-install).

## Database and website operations

- [Databases](databases.md) — catalog, backups, per-database release acceptance
- [Website hosting](website-hosting.md) — dist/proxy and root-domain nginx deployment
- [Architecture — databases and releases](../guides/architecture.md#databases-and-releases) — release model
