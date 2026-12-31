# Calendars, locales, and time zones

KaizenGo separates three settings:

- **UI language** (`en`, `fa`, …) controls translated text and text direction.
- **Calendar** (`gregorian`, `persian`, …) controls how civil dates are displayed, parsed, and grouped. It is independent from language.
- **Time zone** (IANA name such as `Asia/Tehran`) controls how instants are displayed and bucketed. Date-only fields are civil dates and are never shifted by time zone.

Canonical storage remains Gregorian UTC instants (or `YYYY-MM-DD` for date-only fields). Switching calendar or time zone never rewrites business records.

## Adapter pattern

Calendar behavior is implemented by adapters registered in two places with matching contracts and test vectors:

- **Go**: `internal/platform/time` (`Calendar` interface; built-ins in `gregorian.go` and `persian/persian.go`). Adapters convert civil dates (`FromGregorian`, `ToGregorian`) and provide `DaysInMonth`.
- **React**: `internal/spa/src/lib/calendar-adapter.ts` (`CalendarAdapter`). Adapters convert civil dates and expose month/weekday names, input parsing/formatting, month length, and first day of week.

Adding a calendar means implementing the adapter and registering it on both sides. No model, query, or form code needs to change.

`internal/spa/src/lib/calendar-runtime.ts` holds the active calendar, time zone, and language for the SPA and provides `formatCalendarValue`, `useCalendarRuntime`, and export helpers. Date/date-time formatting, `KCalendar`, form date inputs, and record display use this runtime instead of raw `Intl`/`toLocale*` calls.

## Enabled calendars and derived columns

Settings → General lists registered calendars with an enabled toggle. `gregorian` is always enabled and is the canonical storage calendar. Only enabled calendars can be selected as the platform default or by users.

For every stored `date` and `datetime` field, the engine maintains a derived text column named `<field>__cal_<calendar>` (for example `due_at__cal_persian`) holding the civil calendar date (`YYYY-MM-DD`) in the platform default time zone:

- `ensureSchema` adds the column and an `(org_id, column)` index, and backfills existing rows when the column is new.
- Record create/update/import write paths compute the derived values in the same SQL statement as the canonical value.
- `date` fields convert the civil date directly; `datetime` instants are first converted to the platform time zone.
- Enabling a newly registered calendar takes effect for schema columns on the next app mount/schema ensure (restart); existing enabled calendars are ensured at startup.

Example query grouping by Persian month (values are `YYYY-MM-DD` text; month is characters 6–7):

```sql
SELECT left(s.due_at__cal_persian, 7) AS month, count(*)
FROM crm.deals d
GROUP BY 1 ORDER BY 1;
```

## Settings and per-user defaults

The settings app exposes `calendars { id name enabled }`, `defaultCalendar`, `timezone`, and `updateSettings(enabledCalendars, defaultCalendar, timezone, …)`. The preferences app stores per-user `calendar` and `timezone` (migration `002_calendar_timezone.sql`) and resolves effective values against the platform defaults. Switching in Settings or Preferences updates the SPA runtime immediately without a reload.

See [Preferences app](../apps/preferences.md) for the GraphQL contract.
