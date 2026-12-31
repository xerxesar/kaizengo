# Workforce app

`apps/workforce` (`autoInstall: true`, route `/app/workforce`) stores employees and contractors and tracks certification/licence expiry for mining operations.

## Menus

**Employees** and **Certifications** (model lists with forms).

## Models

| Model | Purpose |
|---|---|
| `employee` | `EMP/00001`; optional `userId` link to `identity.user`, first/last name (computed `name`), `employmentType` (`employee`, `contractor`, `labor_hire`), position, department, site, supervisor, contact details, hire/end dates, `status` (`active`, `on_leave`, `terminated`) |
| `certification` | `CERT/00001` per employee: name, type (`license`, `ticket`, `medical`, `induction`, `training`), issuer, issued/expiry dates, `status` (`valid`, `expired`, `pending`) |

## Jobs and commands

- CRUD commands for employees and certifications.
- Job **`certificationExpiry`** (daily `0 7 * * *`, as `role:admin`) calls `refreshCertificationStatuses`, marking certifications `expired` when `expiryDate` is before today and `valid` otherwise.

```graphql
query { workforceEmployees { id code name employmentType position site status } }
mutation { workforceCreateCertification(employeeId: "…", name: "Working at heights", type: "ticket", expiryDate: "2027-06-30") { id code } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Maintenance app](maintenance.md) — work-order labour and employee assignment
- [Apps catalog](index.md)
