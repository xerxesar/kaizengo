import type { AppsMenuSettings } from '@/lib/apps-menu'

export type CalendarOption = { id: string; name: string; enabled: boolean }

export type LocaleOption = { id: string; name: string; dir: 'ltr' | 'rtl' }

export type SettingsLabels = {
  title: string
  subtitle: string
  locale: string
  calendar: string
  shell: string
  save: string
  saved: string
}

export type PlatformSettings = {
  locale: string
  dir: 'ltr' | 'rtl'
  locales: LocaleOption[]
  defaultCalendar: string
  timezone: string
  shellTitle: string
  theme: string
  menuDisplay: string
  calendars: CalendarOption[]
  labels: SettingsLabels
}

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(body.errors.map((e: { message: string }) => e.message).join(', '))
  }
  return body.data as T
}

const settingsQuery = `{
  settings {
    locale dir locales { id name dir }
    defaultCalendar timezone shellTitle theme menuDisplay
    calendars { id name enabled }
    labels { title subtitle locale calendar shell save saved }
  }
}`

export function fetchSettings() {
  return gql<{ settings: PlatformSettings }>(settingsQuery)
}

export function updateSettings(input: {
  locale: string
  defaultCalendar: string
  timezone: string
  shellTitle: string
  theme: string
  menuDisplay: string
}) {
  return gql<{ updateSettings: PlatformSettings }>(
    `mutation (
      $locale: String,
      $defaultCalendar: String,
      $timezone: String,
      $enabledCalendars: [String!],
      $shellTitle: String,
      $theme: String,
      $menuDisplay: String
    ) {
      updateSettings(
        locale: $locale,
        defaultCalendar: $defaultCalendar,
        timezone: $timezone,
        enabledCalendars: $enabledCalendars,
        shellTitle: $shellTitle,
        theme: $theme,
        menuDisplay: $menuDisplay
      ) {
        locale dir locales { id name dir }
        defaultCalendar timezone shellTitle theme menuDisplay
        calendars { id name enabled }
        labels { title subtitle locale calendar shell save saved }
      }
    }`,
    input,
  )
}

const appsMenuFields = `layout columns categoryOrder hiddenApps`

export function fetchAppsMenuSettings() {
  return gql<{ appsMenu: AppsMenuSettings }>(`{ appsMenu { ${appsMenuFields} } }`).then(
    (data) => data.appsMenu,
  )
}

export function updateAppsMenuSettings(input: AppsMenuSettings) {
  return gql<{ updateAppsMenu: AppsMenuSettings }>(
    `mutation (
      $layout: String,
      $columns: Int,
      $categoryOrder: [String!],
      $hiddenApps: [String!]
    ) {
      updateAppsMenu(
        layout: $layout,
        columns: $columns,
        categoryOrder: $categoryOrder,
        hiddenApps: $hiddenApps
      ) { ${appsMenuFields} }
    }`,
    input,
  ).then((data) => data.updateAppsMenu)
}

export type AiProviderOption = {
  id: string
  label: string
  defaultBaseUrl: string
  defaultModel: string
  requiresApiKey: boolean
}

export type AiSettings = {
  provider: string
  baseUrl: string
  model: string
  maxSteps: number
  contextTokens: number
  hasApiKey: boolean
  apiKeyHint: string
  configured: boolean
  missingReason: string
  canEdit: boolean
  providers: AiProviderOption[]
}

const aiSettingsFields = `
  provider baseUrl model maxSteps contextTokens hasApiKey apiKeyHint configured missingReason canEdit
  providers { id label defaultBaseUrl defaultModel requiresApiKey }
`

export function fetchAiSettings() {
  return gql<{ aiSettings: AiSettings }>(`{ aiSettings { ${aiSettingsFields} } }`)
}

export function testAiSettings() {
  return gql<{ testAiSettings: { ok: boolean; message: string } }>(
    `mutation { testAiSettings { ok message } }`,
  ).then((data) => data.testAiSettings)
}

export function updateAiSettings(input: {
  provider: string
  baseUrl: string
  model: string
  maxSteps: number
  contextTokens: number
  apiKey?: string
  clearApiKey?: boolean
}) {
  return gql<{ updateAiSettings: AiSettings }>(
    `mutation (
      $provider: String, $baseUrl: String, $model: String, $maxSteps: Int,
      $contextTokens: Int, $apiKey: String, $clearApiKey: Boolean
    ) {
      updateAiSettings(
        provider: $provider, baseUrl: $baseUrl, model: $model, maxSteps: $maxSteps,
        contextTokens: $contextTokens, apiKey: $apiKey, clearApiKey: $clearApiKey
      ) { ${aiSettingsFields} }
    }`,
    {
      provider: input.provider,
      baseUrl: input.baseUrl,
      model: input.model,
      maxSteps: input.maxSteps,
      contextTokens: input.contextTokens,
      apiKey: input.apiKey?.trim() || null,
      clearApiKey: Boolean(input.clearApiKey),
    },
  )
}

