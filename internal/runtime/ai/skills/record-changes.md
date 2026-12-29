---
name: record-changes
description: Create or update parent and child records atomically with `batch` and refs.
when: The user asks to create, update, or save a multi-record form like a request with lines.
---

For atomic multi-command writes use the `batch` CLI command inside
`platform_shell`. The payload is a JSON array of changes:

```json
[
  {"key":"parent","field":"app.createParent","args":{"title":"Pumps"}},
  {"field":"app.createChild","args":{"parentId":{"$ref":"parent.id"},"qty":2}}
]
```

- `field` is the exact `app.command` name from `ls <app>` / `describe <app.command>`.
- `args` is an object (or JSON string); use `describe` to confirm argument names and enums.
- `{"$ref":"key.id"}` (or `key.field`) links an earlier change's result.
- One failed change rolls back the whole transaction.
- Mutating commands always pause for explicit user approval; never retry a denied command.
