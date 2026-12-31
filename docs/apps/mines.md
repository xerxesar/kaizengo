# Mines app

`apps/mines` is the bundled mining-exploration domain app (`autoInstall: true`, route `/app/mines`). It depends on `maps` for imported map overlays and point layers and ships English and Persian (RTL) locales.

## Surface

Menus under **Mines / Exploration**:

| Menu | Screens / views |
|---|---|
| **Overview** | Overview screen (`MinesOverview`) with exploration stat cards, borehole/sample state charts, recent samples and a mini borehole map |
| **Boreholes** | Collection with table, kanban, pivot, chart and map views; custom `BoreholeForm` |
| **Drilling** | Drilling reports and stops |
| **Samples** | Samples collection/form plus analysis batches |
| **Coding** | Reference catalogs: rock, veinlet, mineral, alteration, color, element, unit, sampling type, sample origin |

## Domain model

| Area | Models |
|---|---|
| **Exploration** | `borehole`, `drilling`, `drilling_line`, `stop`, `log`, `log_mineralization` |
| **Samples & analysis** | `sample`, `sample_result`, `batch` |
| **Catalogs** | `sampling_type`, `sample_origin`, `rock`, `veinlet`, `alteration`, `mineral`, `color`, `element`, `unit` |

Key details:

- **Borehole**: auto codes `BH/00001` / `BH0001`, `holeType` (`powder` / `core`), coordinate format (`latlon` / `utm`) and UTM zone (`32637`–`32641`), collar fields, depth/azimuth/dip, core diameter (`NQ` / `HQ` / `PQ`), computed `diameterDisplay`, `sampleCount`, `showMap`, and `projectId`. It links drilling progress lines, logs and samples.
- **Sample**: linked to borehole/drilling, with location/type/rock/color fields, intervals, computed recovery, core fraction, report date, and one2many results.
- **Batch**: groups samples for laboratory analysis with report date, laboratory, element list, notes, prepared results, and status tracking.
- **Catalogs**: ordered/active reference lists used by forms and reports; several carry unique numbers, codes or short names.

## Replacing exploration data with examples

There is no built-in demo seed command. To replace data with a fresh example campaign, inspect and confirm the deletion scope, remove exploration records in dependency order (assay results → samples → mineralization lines → logs → stops/drilling lines → drillings → batches → boreholes), then create the new records yourself with the normal create commands in one atomic `batch` using existing reference catalog ids. Keep reference catalogs untouched and verify generated codes and counts afterwards.

## State machines

All three lifecycle-guarded records are edited in draft-like states and move through commands, with explicit return/reset paths:

| Record | States | Main transitions |
|---|---|---|
| `borehole` | `draft` → `submitted` → `in_progress` → `completed` | `submitBorehole`, `startBorehole`, `completeBorehole`; returns `resetBoreholeDraft`, `returnBoreholeToInProgress`, `returnBoreholeToSubmitted` |
| `sample` | `draft` → `submitted` → `in_process` → `completed` | `submitSample`, `completeSample`, `prepareSampleResults`; returns `resetSampleDraft`, `returnSampleToInProcess`, `returnSampleToSubmitted`, `returnSampleToDraft` |
| `batch` | `draft` → `submitted` → `sent` → `received` → `completed` | `submitBatch`, `sendBatch`, `receiveBatch`, `completeBatch`, `prepareBatchResults`; returns to `received`, `sent`, `submitted`, `draft` |

Batch creation from samples: `sendSamplesForAnalysis` (alias `sendSamples`) takes `sampleIds`, `reportDate`, optional `laboratory`/`notes`, and required `elementIds`, and returns a new `batch`. Samples must be `submitted` or `in_process`: submit `draft` samples with `submitSample` first, and rewind `completed` samples with `returnSampleToInProcess` before sending them.

Cleanup behavior: assay results can only be edited/deleted while their batch is in `received` state; completed batches must first be returned to `received`. Deleting a non-completed batch removes its batch/sample relation links and soft-deletes its sample results; deleting a sample also soft-deletes its results. Orphaned results whose batch or sample was already deleted remain deletable. When a delete is blocked by a completed sample or batch, the assistant reports the locked records/state and asks permission before rewinding (`returnSampleToInProcess` / `returnBatchToReceived`) and deleting; the guard error includes that rewind hint.

## Overview and maps integration

- `apps/mines/app-pages.yaml` defines the `MinesOverview` page (`/app/mines/overview`) as a layout of `kind: overview` components from `apps/mines/app-pageComponents.yaml`: exploration stat counts, borehole/sample state charts, recent samples and a mini borehole map. Each `KOverview` card renders an existing widget (`KStats`, `KChart`, `KRecentPanel`, `KMapView`) dynamically.
- The overview map card configures a **Boreholes** layer with `latField: latitude`, `lonField: longitude`, label/name and popup fields (`code`, `name`, `holeType`, `driller`, `coordSystem`, `latitude`, `longitude`, `depth`), color and shape.
- `borehole_list` includes `map` in `views: [table, kanban, pivot, chart, map]` and its own map layer configuration (triangle markers). Filters cover hole type (`powder` / `core`) and lifecycle state.
- Map layers, georeferenced image uploads, point imports, URL/local persistence and the georeferencer live in the shared map UI and the headless `apps/maps` attachment store; see [React SPA](../guides/react-spa.md) for the full `KMap` / `KMapView` and `KOverview` contracts.

## Forms, security and locales

- Custom pages: `apps/mines/views/BoreholeForm.page.tsx` and `LogForm.page.tsx`; other record forms are spec-driven.
- ACL: `apps/mines/security.yaml`; migrations under `apps/mines/migrations/` (including mineralization entries and removal of the obsolete `boreholes.hole_number` column/unique constraint; current borehole identifiers are `code` and `name`).
- Bilingual catalogs: `apps/mines/locale/en.po` and `fa.po` (Persian RTL forms and menus).

## Related

- [Apps catalog](index.md) · [Apps system](../guides/apps-system.md)
- [React SPA — maps and overviews](../guides/react-spa.md)
- [CLI examples](../guides/cli.md) — `mines.samples` / `mines.boreholes` queries, filters, grouping, exports and `open mines ...`
