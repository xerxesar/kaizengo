# Enterprise Form & Collection/Table UX Plan

Elevate KaizenGo's spec-driven form and collection/table UX to enterprise ERP level
(Odoo/Linear-inspired) without breaking the platform's layer split:

- `internal/spa/src/components/ui/` — generic presentation primitives (no backend/GraphQL/i18n coupling).
- `internal/spa/src/components/k/` (`@/k`) — CQRS/spec widgets (`useKQuery`, `KTable*`, `KCollection`, `KForm*`, `KSearch`).
- `internal/runtime/engine` / `internal/domain/views` — GraphQL metadata + server list capabilities.
- `apps/home/keymap.yaml` + `apps/home/locale/{en,fa}.po` — declarative shortcuts and bilingual strings.

Everything is automatic for spec screens (`app.yaml` / `pageComponents`); no per-page boilerplate.

---

## Milestone 1 — Backend Sorting & Validation Metadata

### 1.1 Server-side multi-column sorting
- `internal/runtime/engine/list_page.go`
  - Add `OrderBy []string` to `ListPageOpts`; parse `orderBy: [String!]` from `listPageArgs()`.
  - Validate sort tokens (`field`, `field:asc`, `field:desc`) via `s.columnFor` to prevent SQL injection; build `ORDER BY [groupBy cols] [sort cols] updated_at DESC, id ASC`.
  - Add in-memory fallback sorting (`sortRecords`) for non-SQL pageable models and `sortAnyRecords` for virtual models in `listCQRSPage`.
  - Unit tests in `list_page_test.go` for parsing, SQL clause building, invalid fields, and fallback comparator.

### 1.2 Field validation metadata on `{app}Views`
- `internal/domain/views/spec.go` — add `FieldValidate { MinLength, MaxLength, Pattern, Min, Max }` and `Validate *FieldValidate` on `views.Field`.
- `internal/runtime/engine/{screen_view.go,gql.go,register_model_gql.go}` — copy `appspec.FieldSpec.Validate` into view fields; expose GraphQL `validate { minLength maxLength pattern min max }` on `{App}ViewField`.
- `internal/spa/src/lib/model-client.ts` — `FieldValidate` type on `ModelField`; select it in `fetchModelViews`.

---

## Milestone 2 — Enterprise Collection & Table UX

### 2.1 Sorting, columns, density, resizing
- `internal/spa/src/components/ui/table.tsx`
  - `TableHead`: sortable header button, sort direction indicator, multi-sort index badge, column drag-resize handle (double-click resets).
  - `TableSkeletonRows`: layout-preserving skeleton for initial loads.
- `internal/spa/src/components/k/table-prefs.ts` — persisted per-view prefs (hidden columns, column widths, density) in `localStorage`.
- `internal/spa/src/components/k/table-sort.ts` — order token parsing, header click cycling (asc → desc → off; Shift+click multi-sort), client comparator.
- `useKSearchParams` / `useKQuery`: `orderBy` URL state (`?sort=field:desc,...`) passed to `listModelRecordsPage`; passes `orderBy` + `setOrderBy` to views.
- `KCollectionSettings.tsx` — Columns visibility, density switcher, reset, export visible rows; mounted in `KCollection` header and `KTable` toolbar.

### 2.2 Smart cell formatting & relation labels
- `internal/spa/src/components/k/relation.ts` — shared target resolution / label-field cache.
- `internal/spa/src/components/k/useRelationLabels.ts` — batched, cached `many2one` / `many2many` label resolution for table cells.
- `KTableView`:
  - numeric right alignment + locale formatting (`tabular-nums`), boolean check/minus icon, code mono styling, date tooltips, relation label chips.
  - localized action/empty/loading strings; localized row actions compact.
  - loading state preserves existing rows (subtle refetch progress) + skeleton on first load.

### 2.3 Multi-select, bulk actions & export
- Row checkboxes, header select-all-page checkbox, Shift-click range selection, `Ctrl/Cmd+A` / `Escape` / `Space` / `Enter` / arrows / `Home` / `End` keyboard grid navigation.
- `ui/bulk-action-bar.tsx` — floating selection bar with count, clear, bulk delete (confirmed), declarative `actions:` batch execution, Export CSV/JSON.
- `internal/spa/src/lib/export.ts` — CSV (RFC-4180 escaping) / JSON download helper.

### 2.4 Rich filter criteria builder
- `KFilterCriteriaDialog.tsx`: type-aware value editors (relation picker for many2one/many2many, date/datetime pickers, bool select, enum select, numeric input), localized operator labels, relation app context passed from `KSearch`.

---

## Milestone 3 — Enterprise Form UX

### 3.1 Update semantics bugfix + dirty tracking + unsaved guard
- `model-client.ts`: dirty-only updates (`updateModelRecord` accepts changed fields), coerce cleared values to `null`/`""`/`[]` so optional fields can be cleared; created/updated booleans coerced correctly.
- `KForm.tsx`: baseline snapshot, dirty field set, unsaved indicator, Discard button (resets to baseline), Save disabled only while saving or when edit mode has no changes; `beforeunload` + `requestConfirm` guard on dialog close / record switch / New / Cancel.
- `k-screen-record.tsx`: dirty-form registry + guarded record open/select/create/clear/dialog close.

### 3.2 Inline validation & feedback
- `kform-validation.ts`: `required`, `minLength`, `maxLength`, `min`, `max`, `pattern`, numeric/integer checks using metadata from Milestone 1.
- Validate on blur and submit; inline field errors (`aria-invalid`, `aria-describedby`), error border token, form error summary with jump-to-field, auto-switch notebook tab / expand group containing first error, focus+scroll to first invalid control.
- Map server errors mentioning a field to that field.
- `ui/toast.tsx` + `ToastHost` in `Layout`: non-shifting success toast instead of inline success alert.

### 3.3 Sticky bars, record pager, collapsible sections, accessible notebook
- Sticky form header and sticky footer action bar (panel + plain dialog).
- `ScreenRecordProvider`: collection record lists registration; `KRecordPager` (`‹ 3 / 42 ›`) in inline form header and record dialog header with keymap IDs.
- `form-layout.tsx`: collapsible titled groups (persist per group? no — expand/edit-local) with error indicator dots; accessible `FormNotebook` (`role=tablist/tab/tabpanel`, arrow/Home/End keys, active indicator, error dots, auto-switch to error tab).

### 3.4 Enterprise relation picker & embedded lines
- `KRelationField`:
  - keyboard combobox (ArrowUp/Down/Enter/Escape/Backspace chip removal), type-to-open on focus, active highlight, `aria-activedescendant`.
  - open target record (`↗`) when single relation selected and screen context exists.
  - quick-create for label-only/required-with-default target models; selects created record.
- `KFormEmbeddedCollection`:
  - create-mode draft line buffering via `KForm` after-create hooks (lines are saved automatically once parent exists); metadata loads even when parent unsaved.
  - editors for enum/select and bool/checkbox; per-row saving spinner + inline row error; Enter/Tab flow to next row or auto-append row (`+`), Escape removes untouched draft.
  - accessible labels, localized placeholders.

---

## Milestone 4 — Keymap, Locales, Docs & Verification

- `apps/home/keymap.yaml`: `form-discard`, `record_prev`, `record_next` (`data-keymap-id` wired).
- `apps/home/locale/en.po` + `fa.po`: add all new `k.table.*`, `k.filter.*`, `k.form.*`, `k.validate.*`, `k.relation.*`, `k.lines.*`, `keymap.shell.*` keys; run `kaizengo gen-types home`.
- Docs: sync `docs/internals/react-spa.md` and `.cursor/rules/k-components.mdc` for new table/form features.
- Verify:
  - `go test ./internal/runtime/engine/... ./internal/domain/...`
  - `go build ./...`
  - `cd internal/spa && npx tsc --noEmit && npm run build`
