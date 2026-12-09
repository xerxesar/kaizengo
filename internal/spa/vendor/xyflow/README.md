# Vendored xyflow

Source of [`@xyflow/react` 13.0.3](https://github.com/xyflow/xyflow) and [`@xyflow/system` 1.0.1], MIT licensed (see `react/LICENSE` and `system/LICENSE`).

Vite bundles this tree with esbuild (`vite/xyflow-source.ts`) so the browser gets two ESM modules instead of the TS barrel graph. Edit the source here; do not wrap the npm build with pointer-event CSS or overlay handles.

## Changes from upstream

- `viewport-portal` is `pointer-events: none` so the full-size portal cannot steal node/edge input. Toolbars set `pointer-events: auto`.
- `XYEdgeSegment` + `<EdgeSegmentHandle />`: d3-drag on SVG circles in the edge `<g>` (same idea as `XYResizer` / `NodeResizer`).
