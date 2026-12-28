# Audit addon

`apps/audit` is an optional cross-app mutation logger (compiled in via `apps/apps.go`, but **not** `autoInstall`). Enable it by installing from App Manager or adding `audit` to `KaizenGo_APPS`.

## What it does

`apps/audit/module.go` registers three global extension handlers at priority 100:

| Point | Action |
|---|---|
| `model.*.*.afterCreate` | Log `create` |
| `model.*.*.afterUpdate` | Log `update` |
| `model.*.*.afterDelete` | Log `delete` |

Each event writes a structured `slog` record:

```text
audit model mutation action=create point=model.hellospec.greeting.afterCreate app=hellospec model=greeting recordId=… orgId=… userId=…
```

It has no models, migrations, UI, or public GraphQL fields; `app.yaml` only declares `name`, `title`, `summary`, `depends: [home]`, and `spa: false`. It relies on the target apps' `extensions: true` for wildcard model points (for example `hellospec`).

## Related

- [Extension platform plan](../roadmap/extension-platform.md) — extension points and addon model
- [Go SDK — global extension points](../guides/go-sdk.md#global-extension-points)
- [Typesense addon](typesense.md) — another wildcard extension consumer
- [Apps catalog](index.md)
