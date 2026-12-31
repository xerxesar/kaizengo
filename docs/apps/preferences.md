# Preferences app

`apps/preferences` holds each user's personal shell preferences. It is bundled, `autoInstall: true`, and mounts at `/app/preferences/general`.

Users choose:

- **Language** — any locale registered by the platform/apps (`en`, `fa`, …).
- **App menu mode** — `top` (navbar above the page) or `sidebar` (collapsible left-side pane).
- **Theme** — one of the shell themes (`carbon`, `carbon-dark`, `kaizen`, `modern`, `modern-dark`).

Users with no saved preference receive the platform defaults configured in **Settings → General** (locale, default theme, default menu mode). The Preferences screen shows those effective values and a **Reset to defaults** action when a saved row exists.

`security.yaml` grants the `member` role read access to the `preferences.view.Preferences` page view so every signed-in user can open the app; all data access is self-scoped by the authenticated principal instead of a client-supplied user id.

## Data model

The app uses a side table in its own schema (migration `apps/preferences/migrations/001_user_preferences.sql`):

| Column | Meaning |
|---|---|
| `org_id`, `user_id` | Primary key; one preference row per user per organization |
| `locale` | Saved locale id |
| `menu_display` | `top` or `sidebar` |
| `theme` | Saved theme id |
| `updated_at` | Last save timestamp |

Rows are created only when a user saves preferences; resetting removes the row. The table is not exposed as a public model.

## GraphQL

All fields require an authenticated session and only read/write the caller's own row (`auth.Principal`):

```graphql
query {
  userPreferences {
    locale
    dir
    menuDisplay
    theme
    hasPreferences
    defaults { locale menuDisplay theme }
    locales { id name dir }
  }
}

mutation {
  updateUserPreferences(locale: "fa", menuDisplay: "sidebar", theme: "kaizen") {
    locale menuDisplay theme hasPreferences
  }
}

mutation {
  resetUserPreferences { locale menuDisplay theme hasPreferences }
}
```

`locale`, `menuDisplay`, and `theme` on `userPreferences` are always effective values: saved values when present, otherwise the Settings defaults. `defaults` exposes the Settings values separately, and `hasPreferences` reports whether a saved row exists.

## Shell integration

After authentication the SPA fetches `userPreferences` and applies language, menu placement, and theme immediately (see `internal/spa/src/lib/preferences.ts`). Constructing `LayoutMenu` in both placements uses the same menu tree. Menu placement can also be switched from the shell itself: the sidebar bottom control row has a **Move app menu to top bar** button, and the top navbar has a gear dropdown with the reverse switch plus sidebar auto-hide/edge-reveal toggles. Switching placement from the shell updates the user preference via `updateUserPreferences` (falling back to the local hint if the preferences app is unavailable). Locale/theme/menu display values are cached locally only as a startup hint and are replaced by the server-resolved effective preferences on login; sidebar width, auto-hide, and edge-reveal are local browser settings in `kaizengo:menu-pane`.

The platform defaults live in `internal/platform/config` (`Theme`, `MenuDisplay`) and are exposed by the settings app's `settings` / `updateSettings` GraphQL fields.
