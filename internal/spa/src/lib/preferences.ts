import { gqlFetch } from './auth'
import { getI18nLocale, setI18nLocale } from './i18n-runtime'
import { getCalendarRuntime, setCalendarRuntime } from './calendar-runtime'
import { setMenuDisplay, type MenuDisplay } from './menu-display'
import { getTheme, setTheme, type ThemeId } from './theme'

export type PreferenceLocale = {
  id: string
  name: string
  dir: 'ltr' | 'rtl'
}

export type PreferenceCalendar = {
  id: string
  name: string
}

export type PreferenceDefaults = {
  locale: string
  calendar: string
  timezone: string
  menuDisplay: MenuDisplay
  theme: ThemeId
}

export type UserPreferences = {
  locale: string
  dir: 'ltr' | 'rtl'
  calendar: string
  timezone: string
  menuDisplay: MenuDisplay
  theme: ThemeId
  hasPreferences: boolean
  defaults: PreferenceDefaults
  locales: PreferenceLocale[]
  calendars: PreferenceCalendar[]
}

const userPreferencesFields = `
  locale dir calendar timezone menuDisplay theme hasPreferences
  defaults { locale calendar timezone menuDisplay theme }
  locales { id name dir }
  calendars { id name }
`

/** Fetch the signed-in user's effective preferences (saved values or settings defaults). */
export async function fetchUserPreferences(): Promise<UserPreferences> {
  const data = await gqlFetch<{ userPreferences: UserPreferences }>(
    `query { userPreferences { ${userPreferencesFields} } }`,
  )
  return data.userPreferences
}

export async function updateUserPreferences(input: {
  locale: string
  calendar: string
  timezone: string
  menuDisplay: MenuDisplay
  theme: ThemeId
}): Promise<UserPreferences> {
  const data = await gqlFetch<{ updateUserPreferences: UserPreferences }>(
    `mutation ($locale: String!, $calendar: String, $timezone: String, $menuDisplay: String!, $theme: String!) {
      updateUserPreferences(
        locale: $locale, calendar: $calendar, timezone: $timezone,
        menuDisplay: $menuDisplay, theme: $theme
      ) {
        ${userPreferencesFields}
      }
    }`,
    input,
  )
  return data.updateUserPreferences
}

export async function resetUserPreferences(): Promise<UserPreferences> {
  const data = await gqlFetch<{ resetUserPreferences: UserPreferences }>(
    `mutation { resetUserPreferences { ${userPreferencesFields} } }`,
  )
  return data.resetUserPreferences
}

/** Apply effective preferences to the live shell (locale, calendar, timezone, menu, theme). */
export function applyUserPreferences(
  prefs: Pick<
    UserPreferences,
    'locale' | 'dir' | 'calendar' | 'timezone' | 'menuDisplay' | 'theme'
  >,
): void {
  setI18nLocale(prefs.locale, prefs.dir)
  setCalendarRuntime({
    calendarId: prefs.calendar || 'gregorian',
    timezone: prefs.timezone || 'UTC',
    locale: prefs.locale,
  })
  setMenuDisplay(prefs.menuDisplay)
  setTheme(prefs.theme)
}

/**
 * Switch the menu placement immediately and persist it for the signed-in user.
 * Falls back to the local hint when the preferences app is unavailable.
 */
export async function updateMenuDisplayPreference(menuDisplay: MenuDisplay): Promise<void> {
  setMenuDisplay(menuDisplay)
  try {
    await updateUserPreferences({
      locale: getI18nLocale(),
      calendar: getCalendarRuntime().calendarId,
      timezone: getCalendarRuntime().timezone,
      menuDisplay,
      theme: getTheme(),
    })
  } catch {
    /* local menu-display hint already updated */
  }
}
