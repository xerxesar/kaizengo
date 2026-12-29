import { gqlFetch } from './auth'
import { setI18nLocale } from './i18n-runtime'
import { setMenuDisplay, type MenuDisplay } from './menu-display'
import { setTheme, type ThemeId } from './theme'

export type PreferenceLocale = {
  id: string
  name: string
  dir: 'ltr' | 'rtl'
}

export type PreferenceDefaults = {
  locale: string
  menuDisplay: MenuDisplay
  theme: ThemeId
}

export type UserPreferences = {
  locale: string
  dir: 'ltr' | 'rtl'
  menuDisplay: MenuDisplay
  theme: ThemeId
  hasPreferences: boolean
  defaults: PreferenceDefaults
  locales: PreferenceLocale[]
}

const userPreferencesFields = `
  locale dir menuDisplay theme hasPreferences
  defaults { locale menuDisplay theme }
  locales { id name dir }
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
  menuDisplay: MenuDisplay
  theme: ThemeId
}): Promise<UserPreferences> {
  const data = await gqlFetch<{ updateUserPreferences: UserPreferences }>(
    `mutation ($locale: String!, $menuDisplay: String!, $theme: String!) {
      updateUserPreferences(locale: $locale, menuDisplay: $menuDisplay, theme: $theme) {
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

/** Apply effective preferences to the live shell (locale, menu placement, theme). */
export function applyUserPreferences(
  prefs: Pick<UserPreferences, 'locale' | 'dir' | 'menuDisplay' | 'theme'>,
): void {
  setI18nLocale(prefs.locale, prefs.dir)
  setMenuDisplay(prefs.menuDisplay)
  setTheme(prefs.theme)
}
