# Workforce app

`apps/workforce` (`autoInstall: true`, route `/app/workforce`) manages employees and contractors, onboarding templates and onboarding records, employee documents, certifications/licences, leave requests and expiry tracking.

## Menus and pages

| Menu | Pages / lists |
|---|---|
| **People** | **Employees** (action list + full form with Certifications, Documents, Onboarding and Leave tabs), Certifications, Employee documents |
| **Onboarding** | **Employee onboarding** (action list + form with task checklist), **Onboarding templates** (list + form with template task checklist), Onboarding tasks, Template tasks |
| **Leave** | **Leave requests** (submit/cancel action list + form) |

## Models

| Model | Purpose |
|---|---|
| `employee` | `EMP/00001`; optional `userId` link to `identity.user`, name (computed), employment type (`employee`, `contractor`, `labor_hire`), position/trade/department/site, roster pattern, camp, supervisor, contact/address/emergency contact, birth date, licence number/class/expiry, hire/end dates, lifecycle status `active → on_leave / terminated` (`placeOnLeave`, `returnFromLeave`, `terminateEmployee`, `reactivateEmployee`) |
| `certification` | `CERT/00001`: type (`license`, `ticket`, `medical`, `induction`, `training`), issuer, issued/expiry dates, `status` (`valid`, `expired`, `pending`) |
| `employee_document` | `DOC/00001`: document type (`id`, `contract`, `licence`, `medical`, `visa`, `ticket`, `other`), number, issue/expiry dates, file URL, `status` (`valid`, `expired`, `missing`) |
| `onboarding_template` / `onboarding_template_task` | Reusable onboarding checklist: task category (`document`, `induction`, `medical`, `training`, `equipment`, `site_access`, `other`), required flag, sequence, `dueDays`, instructions |
| `employee_onboarding` | Onboarding run (`ONB/00001`) per employee/template with start/target dates and lifecycle `draft → in_progress → completed/cancelled` |
| `onboarding_task` | Per-employee onboarding task with category, required, `dueDate`, `status` (`pending`, `completed`, `waived`), completedAt |
| `leave_request` | `LV/00001`: type (`annual`, `sick`, `personal`, `unpaid`, `study`, `other`), dates, days, reason, lifecycle `draft → submitted → approved/rejected` (`cancelled`) |

## Workflows, jobs and Go handlers

- **`leaveApproval`** (`apps/workforce/app-workflows.yaml`): triggered by `submitLeave`; waits on the **Leave Request Approval** duty and writes `approved`/`rejected`.
- `createEmployeeOnboarding(employeeId, templateId?, startDate?, targetDate?, notes?)` picks the given template (or first active template), creates the onboarding, copies template tasks into onboarding tasks with due dates (`startDate + dueDays`), and moves it to `in_progress`.
- `completeOnboardingTask(id)` marks a task completed; `completeOnboarding(id)` refuses while required tasks are pending, records completion and moves to `completed`; `cancelOnboarding(id)` cancels.
- Job **`certificationExpiry`** (daily `0 7 * * *`, as `role:admin`) calls `refreshCertificationStatuses`, marking certifications and employee documents `expired`/`valid` from their expiry dates.

```graphql
mutation { workforceCreateEmployee(firstName: "Alex", lastName: "Nguyen", employmentType: "employee", position: "Driller", site: "North pit") { id code name } }
mutation { workforceCreateOnboardingTemplate(name: "Site starter") { id code } }
mutation { workforceCreateEmployeeOnboarding(employeeId: "…", templateId: "…") { id code status } }
mutation { workforceCompleteOnboarding(id: "…") { id status completedAt } }
```

`security.yaml` grants the `member` role app access. Locales: English and Persian.

## Related

- [Maintenance app](maintenance.md) — work-order operators, labour lines and employee assignment
- [Apps catalog](index.md)
