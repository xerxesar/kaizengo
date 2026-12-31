# Apps catalog

KaizenGo ships a platform kernel plus loadable apps. Product apps set `autoInstall: true`; sample and addon apps (`hellospec`, `typesense`, `audit`, `status`) are opt-in.

For package layout, app lifecycle, Host bag, shell injection, install/upgrade, and uninstalling, see **[Apps system](../guides/apps-system.md)**. For the module convention, see the **[Go SDK](../guides/go-sdk.md)**.

## Bundled apps

All apps below are blank-imported in `apps/apps.go` except `status`, which is a sample tree not wired into the default build. All use the spec-driven engine, with Go code only for services, routes, hooks, and custom screens.

| App | Auto-install | Route | What it does | Guide |
|---|---|---|---|---|
| `home` | yes | `/app/home` | SPA shell, login gate, shell GraphQL/API, home overview/inbox screens | [Auth](../guides/auth.md) |
| `auth` | yes | — | Login/sessions, `/auth/*`, `me`; session cookie + Bearer principal | [Auth](../guides/auth.md) |
| `identity` | yes | `/app/identity` | Users, org units, companies/sites/projects, memberships, access UI | [Auth](../guides/auth.md) |
| `permissions` | yes | — | RBAC service (`acl_entry`) and Policy/Access UI; engine enforcement | [ACL](../guides/acl.md) |
| `appman` | yes | `/app/appman` | App installation, upgrades, domain rebase conflicts and migrations | [Apps system](../guides/apps-system.md#enable-disable-install) |
| `settings` | yes | `/app/settings` | Locale, calendar, shell title, platform defaults for theme/menu mode, AI settings and keymap settings | [Platform APIs](../guides/platform-apis.md) |
| `preferences` | yes | `/app/preferences` | Per-user language, app menu mode (navbar/sidebar), and theme preferences with Settings defaults fallback | [Preferences app](preferences.md) |
| `automation` | yes | `/app/automation` | Workflow definitions/runs, scheduled and background jobs, inbox APIs | [Automation app](automation.md) · [Workflows and jobs](../guides/workflows-jobs.md) |
| `duties` | yes | `/app/duties` | Duty definitions/triggers/requests: approvals, QC, reviews, queries, contacts, reports; escalation and lifecycle gates | [Duties app](duties.md) |
| `calendar` | yes | `/app/calendar` | Shared calendar tasks linked to records in any app; calendar/kanban/table collection views, standard filters, related-tasks pane | [Calendar app](calendar.md) |
| `procure` | yes | `/app/procure` | Vendors, purchase requisitions, purchase orders, approval workflows and goods receipts that post stock | [Purchasing app](procure.md) |
| `inventory` | yes | `/app/inventory` | Item master, warehouses, immutable stock ledger, balances, transfers, issues and stock counts | [Inventory app](inventory.md) |
| `billing` | yes | `/app/billing` | Vendor bills with three-way matching against POs/receipts, duty approval, posting and vendor payments | [Billing app](billing.md) |
| `maintenance` | yes | `/app/maintenance` | Fleets, assets, meters, PM/EM cycles, work orders, maintenance records, spare parts and labour | [Maintenance app](maintenance.md) |
| `workforce` | yes | `/app/workforce` | Employees, contractors, onboarding templates/runs, documents, certifications and leave | [Workforce app](workforce.md) |
| `forms` | yes | `/app/forms` | Visual question-form designer, calculations/effects, token-shared customer wizard, responses and image assets (stored via `storage`) | [Forms app](forms.md) |
| `website` | yes | `/app/website` | Multi-site CMS (pages/posts/taxonomies/redirects), published GraphQL/REST API, dist upload, media uploads via `storage`, proxy hosting | [Website app](website.md) · [Hosting](../operations/website-hosting.md) |
| `mines` | yes | `/app/mines` | Mining exploration: overview dashboard, boreholes, drilling, logs, samples, analysis batches and catalogs | [Mines app](mines.md) |
| `maps` | yes | — | Headless global map attachment store (imported image layers in `storage`, point layers) used by map UI | [Maps app](maps.md) |
| `storage` | yes | `/app/storage` | Central S3/SeaweedFS object storage (`storage.files`) with Gallery, All files, Upload form, Buckets and a hierarchical Folders tree, Settings → Storage backend settings, metadata, GraphQL and `/api/storage/*` routes | [Storage app](storage.md) |
| `ai` | yes | `/app/ai` | AI assistant sessions, chat dock/page and settings | [AI assistant](ai.md) |
| `typesense` | no | — | Optional Typesense search driver, list search bar addon, and settings UI | [Typesense addon](typesense.md) |
| `audit` | no | — | Optional cross-app mutation audit logger via `model.*.*.after*` extension points | [Audit addon](audit.md) |
| `hellospec` | no | `/app/hellospec` | Sample spec app (`greeting`/`topic`) used by the tutorial | [Tutorial](../tutorial/index.md) |

`apps/status` is a small sample SPA tree in the repository. It is not blank-imported in `apps/apps.go` until you wire it in.

The central [storage app](storage.md) provides S3/SeaweedFS object storage for apps (`storage.files`); Forms, Maps image overlays and Website media uploads use it, while rich-text/page-builder fields still accept URLs.

## Choosing an app guide

| Need | Guide |
|---|---|
| Visual forms and public customer submission links | [Forms app](forms.md) |
| Multi-site CMS, publishing, Next.js static sites, custom domains | [Website app](website.md) · [Website hosting](../operations/website-hosting.md) |
| Mining exploration overview, boreholes, samples, analysis, maps | [Mines app](mines.md) |
| Process automation, workflow runs, scheduled/background jobs | [Automation app](automation.md) · [Workflows and jobs](../guides/workflows-jobs.md) |
| Approvals, QC/review tasks, escalation, lifecycle gates | [Duties app](duties.md) |
| Shared calendar tasks linked to records, calendar/kanban/table views, pane | [Calendar app](calendar.md) |
| Requisition → PO approval → goods receipt → vendor bill → payment | [Purchasing](procure.md) · [Inventory](inventory.md) · [Billing](billing.md) |
| Assets, preventive maintenance, work orders, spare parts, labour | [Maintenance](maintenance.md) · [Inventory](inventory.md) · [Workforce](workforce.md) |
| Maps in the UI and imported layers/georeferencing | [Maps app](maps.md) · [React SPA — maps](../guides/react-spa.md#maps) |
| AI chat, tools, sessions and provider settings | [AI assistant](ai.md) |
| Optional search indexing and settings | [Typesense addon](typesense.md) |
| Optional mutation audit logging | [Audit addon](audit.md) |
| Central file uploads/downloads and S3/SeaweedFS object storage for apps | [Storage app](storage.md) |
| Personal language, menu mode, and theme | [Preferences app](preferences.md) |
