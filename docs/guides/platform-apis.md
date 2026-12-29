# Platform APIs (usage)

How apps use kernel APIs: time, i18n, settings, and the fork-vs-patch model.

Part of the platform guides. Related: [Development workflow](../getting-started/dev-workflow.md), [Internals](../reference/internals.md), and [Go SDK](go-sdk.md). Environment variables are in the [Environment reference](../reference/environment.md).

kaizengo follows a **Linux-like** model: a small platform (“kernel”) exposes stable APIs; **apps** are products that *use* the platform. Customize a product by **forking the app**, not by patching another app's internals.

## Settings

The **settings** app (`apps/settings`) is the UI for platform + shell knobs:

| Setting | Backed by | Effect |
|---------|-----------|--------|
| Locale | `i18n.SetLocale` | Active catalog for `i18n.T`, GraphQL `i18n`, nav titles, and `dir`/`lang` on `<html>` |
| Default calendar | `config.DefaultCalendar` | Platform `ptime.Format` default when no calendar arg is passed |
| Shell title | `config.ShellTitle` | Core SPA brand; live via `kaizengo:settings` event |
| Default theme | `config.Theme` | Theme for users with no personal preference in the Preferences app |
| Default app menu mode | `config.MenuDisplay` | `top` (navbar) or `sidebar` for users with no personal preference |
| Apps menu | `config.AppsMenu` / `.kaizengo/apps-menu.json` | Layout (`columns` / `sections`), category order, columns (1–4), and hidden apps for the Apps dropdown and command palette |

GraphQL: `settings { locale dir locales defaultCalendar shellTitle theme menuDisplay calendars }`,
`updateSettings(locale, defaultCalendar, shellTitle, theme, menuDisplay)`. Personal overrides are managed by the
[Preferences app](../apps/preferences.md): `userPreferences`, `updateUserPreferences(locale, menuDisplay, theme)`,
and `resetUserPreferences`; users without a saved row receive the settings values above.
Apps menu GraphQL: `appsMenu { layout columns categoryOrder hiddenApps }`,
`updateAppsMenu(layout, columns, categoryOrder, hiddenApps)`. The shell reads it from
`GET /api/apps/menu`. Locales are returned as `{ id, name, dir }` — Farsi (`fa`) has
`dir: "rtl"`. The settings query also lists registered calendars from `internal/platform/time`.

## Time / calendars

```go
import ptime "kaizengo/internal/platform/time"

ptime.List()
ptime.Format("persian", time.Now())
```

**Add a calendar driver** (kernel package — see [Internals → project tree](../reference/internals.md#project-tree)):

1. Package under `internal/platform/time/<id>/`
2. `init()` → `ptime.Register(yourCalendar)`
3. Blank-import it from `internal/platform/drivers`

Apps read the user's default calendar from settings (`defaultCalendar` on the `settings` query) and format timestamps with `ptime.Format` in Go or display using app-specific views.

## Localization

**Single source of truth:** user-visible copy lives in gettext `.po` catalogs. SPAs must not hardcode parallel English strings.

### Per-app catalogs

```text
apps/<name>/locale/template.pot   # generated msgid list
apps/<name>/locale/en.po
apps/<name>/locale/fa.po
```

```po
msgid "hellospec.menu.greetings"
msgstr "Greetings"
```

`make generate` writes `locale/template.pot` (msgid list). Translate in `en.po` / `fa.po`.

Load in the app's `Setup` (engine apps do this automatically from `app.yaml` `locales:`):

```go
i18n.MustLoadLocaleDir("apps/hellospec/locale")
```

Platform/nav strings live in embedded `internal/platform/i18n/locale/*.po`.

### API

```go
import "kaizengo/internal/platform/i18n"

i18n.T("hellospec.menu.greetings")
i18n.Tf("welcome.user", name)
i18n.Error("hellospec.error.message_required")
```

App Go should import `kaizengo/internal/platform/i18n`, not `internal/platform/i18n`. The engine loads each app's `locale/*.po` at Setup.

GraphQL:

```graphql
query {
  i18n(prefix: "hellospec.") {
    locale
    dir
    entries { key value }
  }
}
```

Frontend (`@/lib` in the core SPA):

```ts
import { t, setI18nLocale, syncDocumentLocale } from '@/lib'

// Shell boot — settings locale + <html lang dir>
const { locale } = await syncDocumentLocale()
setI18nLocale(locale)

t('hellospec.menu.greetings') // from Vite-compiled apps/*/locale/*.po
```

`.po` files stay the source of truth (Go loads them for menus and GraphQL). Vite compiles them into the SPA at build/dev time so `t()` is synchronous. GraphQL `i18n` remains for server-rendered labels (`GET /api/apps`).

### RTL

| Locale | Direction |
|--------|-----------|
| `en` | `ltr` |
| `fa` | `rtl` |

`applyLocale` / `syncDocumentLocale` set `document.documentElement.dir` and `lang`. UI CSS prefers logical properties (`inset-inline-start`, `margin-inline-start`, …) so layouts flip correctly.

### Add a locale

1. Add `apps/<app>/locale/<id>.po` for each app that needs strings
2. Add `internal/platform/i18n/locale/<id>.po` for nav keys
3. `i18n.RegisterLocale(LocaleInfo{ID: id, Name: "…", Dir: RTL|LTR})` in platform init (or a small locale pack package)

## Apps vs platform

| Want… | Do… |
|-------|-----|
| New calendar for everyone | Platform driver + blank-import in `drivers` |
| New language for an app | Add `apps/<app>/locale/<id>.po` (+ platform `nav` .po if needed) |
| Different HelloSpec UX for a customer | Fork `apps/hellospec` → ship `apps/acme_hellospec` |
| Patch another app's views from code | Use `exports.components` / `extends` on an addon app — not private imports |
| Login / sessions / org users | Use `auth` + `identity` + `internal/host/auth` ([auth.md](auth.md)) |
| Authorize an action | Use `permissions` / `acl.Authorizer` — see [ACL system](acl.md) |
| Cross-app behavior (audit, search) | Install an addon app; use [extension points](../roadmap/extension-platform.md) |
| Share identity users with another app | GraphQL `users` / `user` ([capabilities.md](capabilities.md)) |
| Store uploaded files | Central [storage app](../apps/storage.md): `uses: [storage.files]` + `storage.FromHost(host)` |

## Extension platform

Cross-app addons register on global extension points instead of patching product apps.

- Design: [extension-platform.md](../roadmap/extension-platform.md)
- Capability catalog: [capabilities.md](capabilities.md)
- Out-of-process providers: [grpc-plugins.md](grpc-plugins.md)
- Usage and dispatch details: [Go SDK → extension points](go-sdk.md#global-extension-points)

## Try it

1. Open **Apps → Settings**: set locale **فارسی (rtl)** and default calendar **Persian** — the shell flips to RTL and labels switch to Farsi.
2. Open **Apps → HelloSpec**: copy comes from `apps/hellospec/locale/*.po`; timestamps in views respect the selected calendar when you format them with platform time helpers in Go hooks or custom pages.