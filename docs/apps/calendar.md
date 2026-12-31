# Calendar app

`apps/calendar` is the shared calendar app (`autoInstall: true`, route `/app/calendar`). Users create **tasks** — dated entries such as meetings, reminders, or milestones — and link each one to a record in any other app. The same tasks render as a calendar, kanban, and table through one collection.

## Models

| Model | Role |
|---|---|
| `duty` | One calendar task: `name`, `description`, `startAt`, `endAt`, `allDay`, and optional link fields `targetApp`, `targetModel`, `targetRecordId`, `targetLabel` |

Target fields are plain strings (not foreign keys), so a task can point at any app or dynamic-domain model without adding dependencies between apps. `startAt` and `endAt` are stored as ISO timestamps in UTC; all-day tasks span local calendar days.

## Collection views

The **Calendar** menu opens `/app/calendar`, a spec-driven `KCollection` with three views over the same filtered tasks:

| View | Behavior |
|---|---|
| **Calendar** (default) | Month, week, day, and agenda calendar from `KCalendar`; click an empty day/time slot to create a task prefilled with that time, click a task to open its form |
| **Kanban** | Tasks grouped by `targetApp` (`groupBy`), using the same cards and filters |
| **Table** | Task list with the configured columns |

Search, advanced filter criteria, saved filter templates, view switching, and create/edit/delete all use the standard collection pattern — the calendar view adds a rendering mode, not a separate filter UI. The collection's `calendar:` block binds the model fields:

```yaml
calendar:
  startField: startAt
  endField: endAt
  titleField: name
  allDayField: allDay
  subtitleField: targetLabel
  colorField: targetApp   # values are hashed into the event palette unless they are CSS colors
```

Filter the collection by linked app, model, or record with the regular filter criteria on `targetApp`, `targetModel`, `targetRecordId`, and `targetLabel`; save the criteria as a template to reopen the same slice later. Creating a task from the calendar slot passes `startAt`, `endAt`, and `allDay` defaults into the standard task form dialog.

## Task form

`TaskForm` is the standard spec form for `calendar.task`: date/time fields use the calendar app's `calendarDateTime` widget, and `targetRecordId` uses the `calendarTarget` widget (App → Model → Record picker backed by `platformCatalog`). Standalone tasks (no linked record) are allowed.

## Related-tasks pane

Any app can show the calendar tasks linked to one of its records as a side pane. Declare a `tasks` page component whose `model` is the parent model and mount it next to the form:

```yaml
pageComponents:
  - id: request_tasks
    kind: duties
    model: purchase_request
    label: Tasks

pages:
  - name: RequestForm
    view:
      row:
        resizable: true
        items:
          - { component: form, span: 10 }
          - { component: request_tasks, span: 2 }
```

`KDutiesPanel` queries `calendar.tasks` by `targetApp`, `targetModel`, and `targetRecordId` for the open record, lets users add/edit/delete tasks linked to that record, and self-hides when the calendar app is not installed. The pane refreshes when the screen data revision changes. The Duties app's own pane is the separate `duties` component kind.

## GraphQL

```graphql
query {
  calendarTasks(
    domain: "[[\"startAt\",\"<=\",\"2026-12-31T23:59:59.999Z\"],[\"endAt\",\">=\",\"2026-12-01T00:00:00.000Z\"]]"
    orderBy: ["startAt:asc"]
  ) {
    id name startAt endAt allDay targetApp targetModel targetRecordId targetLabel
  }
}

mutation {
  calendarCreateTask(
    name: "Kickoff"
    startAt: "2026-12-31T09:00:00.000Z"
    endAt: "2026-12-31T10:00:00.000Z"
    targetApp: "procure"
    targetModel: "purchase_request"
    targetRecordId: "…"
    targetLabel: "PR/00001"
  ) { id name }
}
```

The model exposes `calendarTasks` / `calendarTask` queries and `calendarCreateTask` / `calendarUpdateTask` / `calendarDeleteTask` commands; all go through the `calendar.task` model ACL and work from the CLI and AI assistant.

## Related

- [React SPA — calendar and tasks](../guides/react-spa.md#calendar-and-tasks)
- [Go SDK — views](../guides/go-sdk.md)
- [Apps catalog](index.md)
