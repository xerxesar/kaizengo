# Maps app

`apps/maps` is KaizenGo's headless global map attachment store (`spa: false`, `autoInstall: true`). It persists imported image overlays and normalized point-set layers shared across map views; the map UI itself lives in the shared React SPA (`KMap` / `KMapView`). Image overlays are uploaded to the central [storage app](storage.md) (`app: maps`, owner `maps.attachment`) and linked from `data`; deleting the attachment removes the stored object.

## Model

`maps.attachment` is org-scoped (company/project/site context disabled) and keyed by `mapKey` so multiple maps can share layers:

| Field | Purpose |
|---|---|
| `mapKey` | Logical map identifier (indexed) |
| `name`, `kind` (`points` / `image`), `format`, `sourceName` | Layer identity and import metadata |
| `data` | Serialized point set (points) or `/api/storage/files/<id>` central storage URL (image) |
| `pointCount` | Number of points in a point layer |
| `north`, `south`, `east`, `west` | Image overlay bounds |
| `color`, `opacity`, `shape`, `visible`, `sequence` | Layer rendering and ordering |
| `controlPoints` | Georeferencer control points for image overlays |

`shape` accepts `circle`, `square`, `triangle`, `diamond`, `cross`, `plus`, `pin`, `human`, `animal`, `danger`, `star`, and `hexagon`.

## GraphQL

```graphql
query { mapsAttachments(mapKey: "mines") { id name kind format pointCount visible sequence } }
mutation { mapsCreateAttachment(mapKey: "mines", name: "Camp grid", kind: "points", data: "…") { id } }
mutation { mapsUpdateAttachment(id: "…", visible: false, color: "#2563eb") { id visible } }
mutation { mapsDeleteAttachment(id: "…") { id } }
```

`apps/maps/security.yaml` grants members query/command access to attachments.

## UI integration

The map surface is documented in [React SPA — maps](../guides/react-spa.md#maps):

- `KMap` renders generic Leaflet point layers.
- `KMapView` is the spec wrapper for standalone `kind: map` pageComponents.
- Collection views can include `map` in `views:` to plot the current filtered/grouped rows.
- Maps with a persistence key show **Import layer** (image or GeoJSON/CSV point sets) backed by `maps.attachment`, plus the georeferencer for image overlays.
- The [Mines app](mines.md) is the primary consumer (`Map` screen and borehole map views).

## Related

- [Mines app](mines.md)
- [React SPA — maps](../guides/react-spa.md#maps)
- [Apps catalog](index.md)
