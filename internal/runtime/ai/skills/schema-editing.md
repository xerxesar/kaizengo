---
name: schema-editing
description: Safely inspect and change app domains (models, fields, views, menus, commands).
when: The user asks to add or change an app field, model, view, menu, query, or permission.
---

App domains are declarative documents managed through `domain` commands.
Before any change:
1. `domain show <app>` or `domain export <app>` to inspect the current spec.
2. Prefer `--dry-run` first when supported; read validation errors and hints carefully.
3. For field changes that touch stored data, mention migration requirements
   (`--migrate-pre`, `--migrate`, `--no-migrate`) and ask before proceeding.
4. Mutations require user approval; explain the exact change before asking.

After a successful change, re-run `describe`/`ls` if the assistant needs fresh schema.
Never use destructive domain commands (revert/delete/import) unless explicitly requested.
