# Build the Todo app

You will add `apps/todo` by hand so each file is obvious. The CLI (`kaizengo new-app`) scaffolds the same layout if you want a shortcut later.

## 1. Spec

Create `apps/todo/app.yaml`:

```yaml
name: todo
title: Todo
summary: Spec-driven task list
depends:
  - home
  - identity
  - auth
  - permissions
extensions: true
uses:
  - identity.users
  - permissions.rbac
nav:
  labelKey: nav.todo
  route: todo
  order: 50
models:
  - name: task
    internal: true
    fields:
      - name: title
        type: string
        required: true
      - name: done
        type: bool
        default: false
queries:
  - name: tasks
    list: task
  - name: task
    get: task
commands:
  - name: postTask
    create: task
  - name: reviseTask
    update: task
  - name: discardTask
    delete: task
menus:
  - id: tasks
    labelKey: todo.menu.tasks
    children:
      - id: task_list
        labelKey: todo.menu.list
        view: TaskList
      - id: task_new
        labelKey: todo.menu.new
        view: TaskForm
locales:
  - id: en
    name: English
    dir: ltr
```

Field types: `string`, `text`, `int`, `number`, `bool`, `enum`, `date`, `datetime`, `json`, plus relations `many2one`, `one2many`, `many2many` (`relation: app.model` or `model`; `one2many` also needs `inverse:`). Aliases like `float`, `integer`, and `fk` work. Enums need `values:`. Validation keys include `minLength`, `maxLength`, `pattern`, `min`, `max`. A field can also be computed (`compute:`, or `related: topicId.name`); see [Go SDK → fields](../guides/go-sdk.md) and the hellospec greeting. Models that expose GraphQL should set `internal: true` and declare `queries` / `commands` (see [HelloSpec](../apps/index.md) / [Go SDK → CQRS](../guides/go-sdk.md)).

## 2. Module

`apps/todo/module.go`:

```go
package todo

//go:generate go run ../../cmd/kaizengo gen-types todo

import (
	"kaizengo/internal/host/module"
	"kaizengo/internal/runtime/engine"
)

func init() {
	module.Register(engine.New(engine.Options{
		AppName: "todo",
		Version: "0.1.0",
	}))
}
```

Hooks come in the [next page](hooks.md). For now this one-liner is enough: locales, nav, catalog queries, migrations, and the CQRS GraphQL surface all come from the spec.

## 3. Migrations

Every app gets its own Postgres schema (default: the app name). The engine does **not** generate tables from YAML — you write SQL.

`apps/todo/migrations/001_tasks.sql` — create the model table (schema is created by the platform migrator).

```sql
-- todo.task  (table name = plural of model)

CREATE TABLE IF NOT EXISTS tasks (
    id         TEXT PRIMARY KEY,
    org_id     TEXT NOT NULL,
    author_id  TEXT NOT NULL,
    deleted    BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    title      TEXT NOT NULL DEFAULT '',
    done       BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks(org_id, updated_at DESC);
```

System columns (`id`, `org_id`, `author_id`, `deleted`, `created_at`, `updated_at`) are required. Add one column per model field, snake_case (`done` stays `done`).

## 4. Views

Views are React files compiled into the **core** SPA. Pages are `views/<Name>.page.tsx`.

`apps/todo/views/TaskList.page.tsx`:

```tsx
import { t } from '@/lib'
import { KTable, KAppStatus } from '@/k'

export default function TaskList() {
  return (
    <>
      <KTable query="todo.tasks" emptyMessage={t('todo.empty')} />
      <KAppStatus />
    </>
  )
}
```

`apps/todo/views/TaskForm.page.tsx`:

```tsx
import { useState } from 'react'
import { t } from '@/lib'
import { KForm, KFormField, KTable, KAppStatus } from '@/k'

export default function TaskForm() {
  const [refreshToken, setRefreshToken] = useState(0)

  return (
    <>
      <KForm command="todo.postTask" onsuccess={() => setRefreshToken((n) => n + 1)}>
        <KFormField field="title" label={t('todo.create')} placeholder={t('todo.new_placeholder')} />
      </KForm>

      <KTable
        query="todo.tasks"
        emptyMessage={t('todo.empty')}
        className="mt-4"
        refreshToken={refreshToken}
      />

      <KAppStatus />
    </>
  )
}
```

`query="todo.tasks"` / `command="todo.postTask"` are `{app}.{cqrsName}` — the SDK maps them to GraphQL `todoTasks` / `todoPostTask` via `{app}Views`.

## 5. Locale

`apps/todo/locale/en.po`:

```po
msgid ""
msgstr ""
"Language: en\n"
"Content-Type: text/plain; charset=UTF-8\n"

msgid "nav.todo"
msgstr "Todo"

msgid "todo.empty"
msgstr "No tasks yet."

msgid "todo.create"
msgstr "Add task"

msgid "todo.new_placeholder"
msgstr "What needs doing?"

msgid "todo.menu.tasks"
msgstr "Tasks"

msgid "todo.menu.list"
msgstr "All tasks"

msgid "todo.menu.new"
msgstr "New task"
```

`nav.todo` is the Apps menu label (`labelKey` in the spec). Menu keys must match `menus[].labelKey`.

## 6. Register and generate

Blank-import the package in `apps/apps.go`:

```go
import (
	_ "kaizengo/apps/todo"
	// ...existing apps
)
```

Generate types from the spec:

```bash
make generate
# writes apps/todo/__types__/task.go
```

Restart `make dev` (new Go package). Open the shell, pick **Todo** from Apps, and create a task.

!!! warning "Admin only on first run"
    Engine CRUD is gated by ACL in the model layer. The seeded admin role may do everything (`*` / `*`). Other roles need an `acl_entry` for resource `todo.task` (or `todo.*`) — declare it in `security.yaml` and list the file under `security:` in `app.yaml`. See [ACL system](../guides/acl.md).

## Shortcut: CLI

Same layout, generated for you:

```bash
make cli
./bin/kaizengo new-app todo --title Todo
```

The scaffold uses an `item` model and `Items` / `NewItem` views. Rename in `app.yaml` and the view files if you want `task` instead.

Next: [add a hook](hooks.md) so titles are trimmed before they are stored.
