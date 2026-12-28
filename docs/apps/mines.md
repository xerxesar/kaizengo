# Mines app

`apps/mines` is the bundled mining-exploration domain app (`autoInstall: true`, route `/app/mines`). It depends on `maps` for imported map overlays and point layers and ships English and Persian (RTL) locales.

## Surface

Menus under **Mines / Exploration**:

| Menu | Screens / views |
|---|---|
| **Map** | Standalone exploration map (`MinesMap`) with borehole points and imported map layers |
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

## State machines

All three lifecycle-guarded records are edited in draft-like states and move through commands, with explicit return/reset paths:

| Record | States | Main transitions |
|---|---|---|
| `borehole` | `draft` → `submitted` → `in_progress` → `completed` | `submitBorehole`, `startBorehole`, `completeBorehole`; returns `resetBoreholeDraft`, `returnBoreholeToInProgress`, `returnBoreholeToSubmitted` |
| `sample` | `draft` → `submitted` → `in_process` → `completed` | `submitSample`, `completeSample`, `prepareSampleResults`; returns `resetSampleDraft`, `returnSampleToInProcess`, `returnSampleToSubmitted`, `returnSampleToDraft` |
| `batch` | `draft` → `submitted` → `sent` → `received` → `completed` | `submitBatch`, `sendBatch`, `receiveBatch`, `completeBatch`, `prepareBatchResults`; returns to `received`, `sent`, `submitted`, `draft` |

Batch creation from samples: `sendSamplesForAnalysis` (alias `sendSamples`) takes `sampleIds`, `reportDate`, optional `laboratory`/`notes`, and required `elementIds`, and returns a new `batch`.

## Map and maps integration

- `apps/mines/app-pageComponents.yaml` defines the standalone `map` page component (`kind: map`) with a **Boreholes** layer configured with `latField: latitude`, `lonField: longitude`, label/name and popup fields (`code`, `name`, `holeType`, `driller`, `coordSystem`, `latitude`, `longitude`, `depth`), color and shape.
- `borehole_list` includes `map` in `views: [table, kanban, pivot, chart, map]` and its own map layer configuration (triangle markers). Filters cover hole type (`powder` / `core`) and lifecycle state.
- Map layers, georeferenced image uploads, point imports, URL/local persistence and the georeferencer live in the shared map UI and the headless `apps/maps` attachment store; see [React SPA](../guides/react-spa.md) for the full `KMap` / `KMapView` contract.

## Forms, security and locales

- Custom pages: `apps/mines/views/BoreholeForm.page.tsx` and `LogForm.page.tsx`; other record forms are spec-driven.
- ACL: `apps/mines/security.yaml`; migrations under `apps/mines/migrations/` (including mineralization entries).
- Bilingual catalogs: `apps/mines/locale/en.po` and `fa.po` (Persian RTL forms and menus).

## Related

- [Apps catalog](index.md) · [Apps system](../guides/apps-system.md)
- [React SPA — maps](../guides/react-spa.md)
- [CLI examples](../guides/cli.md) — `mines.samples` / `mines.boreholes` queries, filters, grouping, exports and `open mines ...`
