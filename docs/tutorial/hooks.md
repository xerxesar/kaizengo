# Hooks

YAML covers fields, validation, and CRUD. Use Go hooks when a rule cannot be declared — normalize input, reject a value, or block a delete.

To hide a model’s write API from GraphQL (and any other external caller) without a protect hook, set `internal: true` on the model spec. In-process posting still writes with `engine.WithInternal(ctx)`. See [Go SDK → models](../internals/go-sdk.md).

## Register

In `apps/todo/module.go`:

```go
func init() {
	app := engine.New(engine.Options{
		AppName: "todo",
		Version: "0.1.0",
	})
	module.Register(app.Hooks("task", taskHooks()))
}
```

`Hooks` is keyed by **model name** (`task`), not the app name.

For larger apps, put hooks next to the model spec and register from `init()`:

```go
// apps/todo/models/task/hooks.go
package task

func init() {
	engine.RegisterModelHooks("todo", "task", engine.Hooks{
		BeforeCreate: trimTitle,
		BeforeUpdate: trimTitle,
	})
}
```

Alternatively register in `module.go` with `module.Register(app.Hooks("task", taskHooks()))` as in the block above — the engine picks hooks up during `Setup`.

## Trim titles

`apps/todo/hooks.go`:

```go
package todo

import (
	"strings"

	"kaizengo/internal/runtime/engine"
)

func taskHooks() engine.Hooks {
	return engine.Hooks{
		BeforeCreate: trimTitle,
		BeforeUpdate: trimTitle,
	}
}

func trimTitle(hc engine.HookContext) error {
	title, ok := hc.Fields["title"].(string)
	if !ok {
		return nil
	}
	hc.Fields["title"] = strings.TrimSpace(title)
	return nil
}
```

`Before*` hooks run **before** spec validation and the event append. Mutate `hc.Fields` in place. Return an error to abort the mutation (the client sees a GraphQL error).

## Pipeline

Every model **create**, **update**, and **delete** follows the same hook lifecycle. ACL and field normalization run first; then Before* hooks can still change or reject the write; After* hooks run only after Postgres has the new row.

```mermaid
flowchart TD
  GQL[GraphQL CRUD] --> ACL[ACL + normalize fields]
  ACL --> AppB[App Before*]
  AppB --> ExtB[Extension Before*]
  ExtB --> Comp[Computed + Compute hooks]
  Comp --> Val[appspec validate]
  Val --> SQL[SQL insert / update / delete]
  SQL --> Rec[Load hc.Record]
  Rec --> AppA[App After*]
  AppA --> ExtA[Extension After*]
  ExtA --> Idx[Search index sync]
```

```text
ACL → normalize → app Before* → extension Before*
→ compute → validate → SQL → app After* → extension After* → search
```

| Stage | Your hook runs here | Error aborts mutation? | `hc.Fields` | `hc.Record` |
|-------|---------------------|-------------------------|-------------|-------------|
| **BeforeCreate / BeforeUpdate** | Before SQL | Yes | Mutable | Update: previous row |
| **AfterCreate / AfterUpdate / AfterDelete** | After SQL | No (logged) | Final input | Current row |
| **Compute** (on `compute: hook`) | With computes, before validate | Yes | Filled in place | Previous on update |

Extension points use names like `model.todo.task.beforeCreate`. Other apps can register on those points when the target app sets `extensions: true` in `app.yaml` ([global hooks](../internals/go-sdk.md#global-extension-points)). Full platform view: [Lifecycles → request path](../lifecycles.md#request-path-model-write).

`After*` sees `hc.Record` from the database. Do not use After hooks for invariants — the write already happened. Use them for logging or side work that may fail independently.

`hellospec` is a fuller example: it prefixes messages, rejects a blocked word, prevents deleting greetings marked `[protected]`, and uppercases `shout` from a compute hook. `length`, `label`, and `topicName` are declared formulas in `app.yaml` and do not need Go.

## Computed fields

Put formulas in `app.yaml` when the value is a pure function of the row:

```yaml
- name: length
  type: int
  compute: len(message)
- name: shout
  type: string
  compute: hook
  depends: [message]
```

`compute: hook` calls `Hooks.Compute["shout"]`. See `apps/hellospec/hooks.go`.

## Restart and try

Restart `make dev`, create a task with leading spaces, and confirm the stored title is trimmed.

Next: [advanced — ORM, services, and custom pages](advanced/index.md).
