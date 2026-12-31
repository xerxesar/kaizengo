---
name: list-filtering
description: Filter, search, group, sort, and page list queries using key=value args.
when: The user asks to find, filter, search, group, sort, or summarize a list of records.
---

List queries accept key=value arguments:
- `q=<text>` full-text/quick search, with optional `searchIn=field1,field2`
- `domain='<json array>'` structured filters; leaves are `[field, op, value]`
  with ops `=`, `!=`, `>`, `<`, `>=`, `<=`, `like`, `ilike`, `in`,
  `not in`, `is set`, `is not set`; prefix `|`, `&`, `!` combine leaves
- `groupBy=f1,f2`, `orderBy=field` or `orderBy=field:desc`
- `page=1`, `pageSize=50`

Use `describe <app.list>` to confirm exact field names and enum values before
filtering. `groupBy` and `orderBy` accept only stored column fields for that
exact model: read the model context `groupBy/orderBy fields` line or the
`describe` `groupable/orderable fields` list instead of guessing; a lifecycle
field may be named `state` rather than `status`, and sibling models can use a
different field name. Use companion queries `<list>Count` for totals and
`<list>Groups groupBy=...` for buckets. Prefer `query` over raw `gql`.
Example: `query procure.requests domain='[["status","=","open"]]' orderBy=updatedAt:desc pageSize=20`
