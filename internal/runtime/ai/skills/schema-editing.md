---
name: schema-editing
description: Safely inspect and change app domains (models, fields, views, menus, commands).
when: The user asks to add or change an app field, model, view, menu, query, or permission.
---

App domains are declarative documents managed through `domain` commands.
Before any change:
1. `domain show <app>` or `domain export <app>` to inspect the current spec
   (`domain summary <app>` and `domain show-view <app> <name>` for focused reads).
   Page-based apps keep screens under `pages` and widgets under `pageComponents`;
   `domain show-view`/`set-view` handle both pages and legacy `views`.
   Use `domain show-components <app>`, `domain show-component <app> <id>`, and
   `domain add-component`/`set-component`/`remove-component` to inspect or edit
   page widgets such as overview charts and collection cards.
2. Prefer `--dry-run` first when supported; read validation errors and hints carefully.
   `domain diff`/`apply` take the full YAML document (`<<EOF … EOF`), not an app
   name or a partial section; prefer focused helpers for single-section edits.
3. For field changes that touch stored data, mention migration requirements
   (`--migrate-pre`, `--migrate`, `--no-migrate`) and ask before proceeding.
4. Mutations require user approval; explain the exact change before asking.

After a successful change, re-run `describe`/`ls` if the assistant needs fresh schema.
Never use destructive domain commands (revert/delete/import) unless explicitly requested.
