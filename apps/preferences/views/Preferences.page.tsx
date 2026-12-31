import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  applyUserPreferences,
  Card,
  fetchUserPreferences,
  FormActions,
  FormSection,
  resetUserPreferences,
  t,
  THEMES,
  updateUserPreferences,
  type MenuDisplay,
  type ThemeId,
  type UserPreferences,
} from '@/lib'
import { KAppStatus } from '@/k'

function timezoneOptions(current: string): string[] {
  let zones: string[] = []
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
    zones = intl.supportedValuesOf?.('timeZone') ?? []
  } catch {
    zones = []
  }
  if (!zones.length) zones = ['UTC', 'Asia/Tehran', 'Europe/London', 'America/New_York']
  return current && !zones.includes(current) ? [current, ...zones] : zones
}

export default function Preferences() {
  const [preferences, setPreferences] = useState<UserPreferences | null>(null)
  const [locale, setLocale] = useState('')
  const [calendar, setCalendar] = useState('gregorian')
  const [timezone, setTimezone] = useState('UTC')
  const [menuDisplay, setMenuDisplay] = useState<MenuDisplay>('top')
  const [theme, setTheme] = useState<ThemeId>('modern-dark')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function applyLoaded(next: UserPreferences) {
    setPreferences(next)
    setLocale(next.locale)
    setCalendar(next.calendar)
    setTimezone(next.timezone)
    setMenuDisplay(next.menuDisplay)
    setTheme(next.theme)
  }

  async function load() {
    setLoading(true)
    setError('')
    setSaved(false)
    try {
      applyLoaded(await fetchUserPreferences())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const next = await updateUserPreferences({ locale, calendar, timezone, menuDisplay, theme })
      applyLoaded(next)
      applyUserPreferences(next)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function reset() {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const next = await resetUserPreferences()
      applyLoaded(next)
      applyUserPreferences(next)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  return (
    <>
      {error ? (
        <Alert variant="danger" className="mb-4">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label={t('shell.dismiss')}
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}
      {saved ? (
        <Alert variant="success" className="mb-4">
          <div className="min-w-0 flex-1">{t('preferences.saved')}</div>
        </Alert>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label={t('shell.loading')}>
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : preferences ? (
        <Card className="max-w-lg" title={t('preferences.heading')}>
          <p className="m-0 text-sm text-[var(--kg-text-secondary)]">
            {t('preferences.description')}
          </p>
          {!preferences.hasPreferences ? (
            <Alert variant="info" className="mt-4">
              <div className="min-w-0 flex-1">{t('preferences.using_defaults')}</div>
            </Alert>
          ) : null}
          <form className="mt-5 flex flex-col gap-5" onSubmit={submit}>
            <FormSection
              title={t('preferences.language')}
              description={t('preferences.language_desc')}
            >
              <Select value={locale} onValueChange={setLocale}>
                <SelectTrigger aria-label={t('preferences.language')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {preferences.locales.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name} ({item.dir})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSection>

            <FormSection
              title={t('preferences.calendar')}
              description={t('preferences.calendar_desc')}
            >
              <Select value={calendar} onValueChange={setCalendar}>
                <SelectTrigger aria-label={t('preferences.calendar')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {preferences.calendars.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSection>

            <FormSection
              title={t('preferences.timezone')}
              description={t('preferences.timezone_desc')}
            >
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger aria-label={t('preferences.timezone')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {timezoneOptions(timezone).map((zone) => (
                    <SelectItem key={zone} value={zone}>
                      {zone}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSection>

            <FormSection
              title={t('preferences.menu')}
              description={t('preferences.menu_desc')}
            >
              <Select
                value={menuDisplay}
                onValueChange={(value) => setMenuDisplay(value as MenuDisplay)}
              >
                <SelectTrigger aria-label={t('preferences.menu')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="top">{t('preferences.menu_navbar')}</SelectItem>
                  <SelectItem value="sidebar">{t('preferences.menu_sidebar')}</SelectItem>
                </SelectContent>
              </Select>
            </FormSection>

            <FormSection
              title={t('preferences.theme')}
              description={t('preferences.theme_desc')}
            >
              <Select value={theme} onValueChange={(value) => setTheme(value as ThemeId)}>
                <SelectTrigger aria-label={t('preferences.theme')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {THEMES.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormSection>

            <FormActions>
              <Button type="submit" disabled={saving}>
                {saving ? '…' : t('preferences.save')}
              </Button>
              {preferences.hasPreferences ? (
                <Button type="button" variant="secondary" disabled={saving} onClick={reset}>
                  {t('preferences.reset')}
                </Button>
              ) : null}
            </FormActions>
          </form>
        </Card>
      ) : null}

      <KAppStatus />
    </>
  )
}
