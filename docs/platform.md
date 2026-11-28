# Platform

Systems an app is built against. The layer model is [Architecture](architecture.md). Repo workflow is [Development](development/index.md).

| Guide | Use when you need to… |
|-------|------------------------|
| [Apps](apps.md) | Register an app, install and upgrade it, use the Host bag |
| [Auth, identity, and permissions](auth.md) | Sessions, login, users, orgs |
| [ACL](acl.md) | Resource ids, `security.yaml`, enforcement |
| [Capabilities](capabilities.md) | `provides` / `uses` and the identity user contract |
| [GraphQL](graphql.md) | The runtime field registry and auth-aware clients |
| [CLI](cli.md) | Web terminal, native `kaizen`, and `kaizengo` scaffolding |
| [External Go apps](grpc-plugins.md) | Domain, hooks, and handlers over go-plugin + gRPC |

Time, calendars, localization, and the settings UI are [Platform APIs](development/platform.md).

## Workflows

The runner is `internal/platform/workflow`. Run, step, notification, and mail rows are in the `kaizengo` schema. Each step is `pending`, `leased`, `waiting`, `succeeded`, or `failed`. A failure is stored, the requester and `role:manager` are told, and later steps stay pending.

Definitions are `workflows:` on the app that owns the process. A step is one of `notify` (tell an audience and continue), `hold` (pause until an assignee releases it), `command`, `query`, or `condition` (compare a field to a value and follow yes/no edges). Without `flow.edges`, steps run in list order; with a graph, the runner follows `flow.edges` (1→many fan-out, many→1 with `join: all|any` on the target step). A hold with `signal: approval` continues on approved and fails on rejected. A hold with `signal: resume` only continues. Commands and queries are named (`inventory.createReceiptDraft`). The runner calls them in-process, as the user who started the run. Hooks only start work when a command succeeds; they are not the step body.

An audience is `role:<permissions role name>`, `user:<id>`, or a `$.input` / `$.steps` path that resolves to a user id. `role:` is looked up on `permissions.role` and `permissions.user_role` in the run's org. Each matched user gets a notification and a mail row. The shell inbox shows only the signed-in user's rows. Approval is accepted only from those users. A step may set `status:` and the workflow may set `record:` so the runner writes that enum (and the run id) back onto the business record.

`apps/workflow` exposes `workflowRuns`, `workflowRun`, `workflowNotifications`, `workflowInbox`, `workflowMarkRead`, `workflowMarkAllRead`, and `workflowApprove`. The shell command is `workflow`. Runs are the **Runs** screen. The bell in the shell bar and the Home collections open that item in a form. Home also shows dismissible help banners. **Notifications** and **Mail** are Core menu screens: a resizable list and form declared on the view (`span` 1 and 3), with **Mark all read** on the list. The models are virtual and list the signed-in user's rows. The **Editor** screen is a React Flow canvas: it loads an app's tip, edits `workflows:`, and saves with `platformSetWorkflows`, which replaces only that section on the current tip. Success and failure show in the editor header. Drag step types from the palette, connect nodes by handle, and add condition branches (yes/no). Layout is stored under `flow.layout`. The compiled samples are `procure` (request list, status stepper, and approve/reject on the open request), `inventory` (receipt drafts), and `billing` (invoice drafts). Pass `failReceipt: true` on submit to leave the run failed on the receipt step with no invoice. The purchase sample addresses `role:manager`, which is a permissions role name, not the seeded `admin` role.

The cross-app addon design is a roadmap: [Extension platform plan](extension-platform.md).
