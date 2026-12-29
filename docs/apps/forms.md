# Forms app

`apps/forms` is KaizenGo's interactive form builder and public response collector. It is bundled, `autoInstall: true`, and mounts in the shell at `/app/forms` (Persian and English UI).

Staff design multi-page question forms under **Questions** and review submissions under **Responses**. Customers open a private per-form share link without a KaizenGo account; the share token is the only credential.

## Screens

| Screen | Route | Purpose |
|---|---|---|
| **Question forms** | `/app/forms/question_forms` | Form list + **New Question Form**, share action, copyable public link |
| **Question builder** | `/app/forms/question_forms` → open a form | Visual designer: pages, questions, choices, images, calculations, import/export JSON, preview, share dialog |
| **Responses** | `/app/forms/response_list` | Submitted responses with filters for sent, answered, approved; answers summary and total |
| **Response detail** | `/app/forms/response_list` → open a row | Customer fields, status, calculated total, readable answer summary |
| **Customer wizard** | `/app/pub/forms/PublicResponse/<shareToken>` | Public multi-step form rendered in `PublicViewHost` (no shell/login) |

The starter website form (`website` / Persian sample with `price_est` and `monthly` calculations) is seeded once per org when that org has no question forms yet.

## Data model

| Model | Fields and behavior |
|---|---|
| `question_form` | `name` (unique), `title`, `kind` (`website`, `service`, `custom`), `description`, `currency` (default `IRR`), `active`, `definition` (JSON: SurveyJS pages/elements + KaizenGo extensions), `shareToken`, `shareExpiresAt`, computed `shareLink`, one2many `responses` |
| `response` | `formId`, derived `title`, customer columns (`customerCompany`, `customerName`, `customerPhone`, `customerEmail`, `customerNote`), `status` (`draft`, `sent`, `answered`, `approved`, `rejected`), `total` (int), `answers` (JSON), `calculations` (JSON), `approvedAt`, computed `answersSummary` |
| `form_asset` | `formId`, `fileName`, `mimeType`, `size`, `fileId` (central [storage app](storage.md) file), legacy `content` (base64 fallback); stores designer images and customer file answers |

### Share links and tokens

- A form gets a random 256-bit `shareToken` when created. `shareLink` is computed as `/app/pub/forms/PublicResponse/<token>?lang=fa`.
- `shareQuestionForm` rotates the token and sets `shareExpiresAt` to 30 days from now, immediately invalidating the previous link. Existing responses are kept.
- Expired links return HTTP `410 Gone` on answer/approve calls; `GET` reports `expired: true`.
- Each visitor answers in their own response row, created on the first save and resumed via the returned `responseId`. A foreign or stale `responseId` starts a new response.
- Responses with status `approved` or `rejected` are read-only (`409 Conflict`).

### Answers and statuses

- `draft` / `sent` responses become `answered` on the first save.
- `approve` validates required questions, recomputes the total, sets `status: approved` and `approvedAt`, and copies customer identity answers from the reserved keys `customerCompany`, `customerName`, `customerPhone`, `customerEmail`, and `customerNote` into the typed response columns.
- `answersSummary` renders selected option labels and file names for staff lists/forms.

## Definition JSON

The definition stored in `question_form.definition` is SurveyJS-style JSON:

```json
{
  "pages": [
    {
      "name": "project",
      "title": "Project",
      "elements": [
        {
          "type": "radiogroup",
          "name": "siteType",
          "title": "Site type",
          "isRequired": true,
          "choices": [
            { "value": "corporate", "text": "Corporate" },
            {
              "value": "catalog",
              "text": "Catalog",
              "effects": [{ "calculation": "price_est", "operation": "add", "value": 40000000 }]
            }
          ]
        }
      ]
    }
  ],
  "calculations": [
    { "key": "price_est", "label": "Estimate", "baseValue": 250000000, "format": "currency", "primary": true },
    { "key": "monthly", "label": "Monthly", "expression": "round(price_est / 12)", "format": "currency" }
  ]
}
```

### Supported question types

The designer and importer normalize SurveyJS types and common aliases:

`radiogroup` (`single`, `single_choice`), `checkbox` (`multi`, `checkboxes`), `dropdown` (`select`), `imagepicker`, `ranking`, `text` (`number`/`email`/`phone`/`textarea` aliases map to `text`/`comment`, with `inputType`), `comment`, `boolean`, `rating`, `slider`, `file`, `image`, `html`, and `panel`.

### Images and files

- Per-question images use `imageLink` (uploaded via `/api/forms/assets`), and markdown image syntax `![alt](url)` is supported in titles/descriptions. New uploads are stored by the central [storage app](storage.md) with owner `forms.form_asset`; legacy base64 rows still serve as a fallback when S3 is not configured.
- `imagepicker` choices may use image URLs; labels are shown below the images and bare URLs/domains are auto-linked.
- `file` questions upload customer images through the token-scoped endpoint. Public definition URLs are rewritten from staff asset URLs to `/api/forms/public/<token>/assets/<id>` so customers never need a session.
- Uploads are validated by content type: PNG, JPEG, WebP, GIF only; SVG is rejected. Limits: 5 MB per file, 8 MB request body, up to 20 files per question.

### Import / Export JSON

The designer's **Import JSON / Export JSON** accepts:

- Plain SurveyJS form JSON (`pages` → `elements` → `choices`), or
- A KaizenGo export envelope `{ format: "kaizengo.forms/v1", meta, definition }`.

Import normalizes question types/aliases, `effects`, `calculations`, and `pages/questions/choices`, and returns warnings for unsupported question types or effect operations/targets. `image`, `html`, and `panel` elements round-trip.

## Calculations and option effects

Definitions may carry a top-level `calculations` array. Two kinds are supported:

- **Value calculation** (`baseValue` only): starts at `baseValue` and changes through choice `effects` (`operation: add | subtract | reset`; `reset` sets it to 0). Effects apply in question/choice definition order for selected choices; effects targeting formula calculations are ignored.
- **Formula calculation** (`expression`): derived from question keys, calculation keys, and functions.

Supported expression syntax:

- Literals: numbers, `'single'` / `"double"` quoted strings, `true` / `false`
- Identifiers: question keys and calculation keys
- Operators: `+ - * / %`, `= == != <> < <= > >=`, `&& and`, `|| or`, `! not`, parentheses
- Functions: `has(q, value)`, `count(q)`, `sum(...)`, `max(...)`, `min(...)`, `abs(x)`, `round(x[, digits])`, `floor(x)`, `ceil(x)`, `len(text)`, `number(x)`, `iif(cond, a, b)`

Calculations evaluate live in the browser (`apps/forms/ui/calculator.ts`) and authoritatively in Go (`apps/forms/calc.go`) on save and approve. Keep the two evaluators in sync when changing syntax or functions. The stored response `total` is the `primary` calculation, else the calculation keyed `total`, else the first calculation; forms without calculations store `0`.

## HTTP API

### Public customer API (token-scoped, no session)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/forms/public/{token}` | Form definition (public asset URLs rewritten), optional `?responseId=` to resume a response, `expired` flag |
| `POST` | `/api/forms/public/{token}/answers` | Save draft/answered response; body `{ answers, responseId? }`; validates answers/files and recomputes calculations |
| `POST` | `/api/forms/public/{token}/approve` | Finalize response; validates required questions/files, recomputes total, copies customer columns, sets `approved` |
| `POST` | `/api/forms/public/{token}/upload` | Upload a customer image for a `file` question |
| `GET` | `/api/forms/public/{token}/assets/{assetId}` | Serve an uploaded image to the token holder |

### Staff asset API (session + ACL)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/forms/assets` | Upload a designer/image asset (`{ fileName, mimeType, data, formId? }`) |
| `GET` | `/api/forms/assets/{id}` | Serve a staff asset |

## Permissions and security

- Staff operations for `question_form`, `response`, and `form_asset` are granted to the `member` role in `apps/forms/security.yaml`; admins have the wildcard grant.
- Public requests run with internal model access scoped by the form's `orgId` and token; they never use the staff session.
- Public answers are sanitized, file references must belong to the form/token, required checks run on approve, and client-supplied totals are ignored.
- `apps/forms/hooks.go` mints tokens on create and computes `shareLink` and `answersSummary`; `apps/forms/definition.go` parses/normalizes definitions; `apps/forms/commands.go` implements token rotation; `apps/forms/assets.go` implements uploads/serving.

## Related

- [Apps catalog](index.md) · [Apps system](../guides/apps-system.md)
- [Public pages in the SPA](../guides/react-spa.md) — `/app/pub/<app>/<View>/*` and `PublicViewHost`
- [Auth](../guides/auth.md) and [ACL](../guides/acl.md)
