import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  Card,
  FormActions,
  FormSection,
  t,
  THEMES,
  type MenuDisplay,
  type ThemeId,
} from '@/lib'
import { KAppStatus } from '@/k'
import { fetchSettings, updateSettings, type PlatformSettings } from '../lib/graphql'

function OptionSelect(props: {
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  'aria-label'?: string
}) {
  return (
    <Select value={props.value || undefined} onValueChange={props.onChange}>
      <SelectTrigger aria-label={props['aria-label']}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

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

export default function General() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null)
  const [locale, setLocale] = useState('')
  const [defaultCalendar, setDefaultCalendar] = useState('')
  const [timezone, setTimezone] = useState('UTC')
  const [enabledCalendars, setEnabledCalendars] = useState<string[]>(['gregorian'])
  const [shellTitle, setShellTitle] = useState('')
  const [theme, setTheme] = useState<ThemeId>('modern-dark')
  const [menuDisplay, setMenuDisplay] = useState<MenuDisplay>('top')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    setSaved(false)
    try {
      const data = await fetchSettings()
      setSettings(data.settings)
      setLocale(data.settings.locale)
      setDefaultCalendar(data.settings.defaultCalendar)
      setTimezone(data.settings.timezone)
      setEnabledCalendars(data.settings.calendars.filter((c) => c.enabled).map((c) => c.id))
      setShellTitle(data.settings.shellTitle)
      setTheme(data.settings.theme as ThemeId)
      setMenuDisplay(data.settings.menuDisplay as MenuDisplay)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!settings) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const data = await updateSettings({
        locale,
        defaultCalendar,
        timezone,
        enabledCalendars,
        shellTitle,
        theme,
        menuDisplay,
      })
      setSettings(data.updateSettings)
      setTheme(data.updateSettings.theme as ThemeId)
      setMenuDisplay(data.updateSettings.menuDisplay as MenuDisplay)
      setSaved(true)
      window.dispatchEvent(
        new CustomEvent('kaizengo:settings', {
          detail: {
            shellTitle: data.updateSettings.shellTitle,
            locale: data.updateSettings.locale,
            dir: data.updateSettings.dir,
            timezone: data.updateSettings.timezone,
            calendar: data.updateSettings.defaultCalendar,
            theme: data.updateSettings.theme,
            menuDisplay: data.updateSettings.menuDisplay,
          },
        }),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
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
        <Alert variant="danger">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label="Dismiss"
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}
      {saved && settings ? (
        <Alert variant="success">
          <div className="min-w-0 flex-1">{t('settings.saved')}</div>
        </Alert>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : settings ? (
        <Card className="max-w-lg">
          <form className="flex max-w-md flex-col gap-5" onSubmit={submit}>
            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label>{t('settings.locale')}</Label>
              <OptionSelect
                value={locale}
                options={settings.locales.map((l) => ({
                  value: l.id,
                  label: `${l.name} (${l.dir})`,
                }))}
                onChange={setLocale}
                aria-label={t('settings.locale')}
              />
            </div>

            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label>{t('settings.calendar')}</Label>
              <OptionSelect
                value={defaultCalendar}
                options={settings.calendars.filter((c) => enabledCalendars.includes(c.id)).map((c) => ({ value: c.id, label: c.name }))}
                onChange={setDefaultCalendar}
                aria-label={t('settings.calendar')}
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label>{t('settings.enabled_calendars')}</Label>
              {settings.calendars.map((calendar) => (
                <label key={calendar.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={enabledCalendars.includes(calendar.id)}
                    disabled={calendar.id === 'gregorian'}
                    onChange={(e) => {
                      setEnabledCalendars((prev) =>
                        e.target.checked
                          ? [...prev, calendar.id]
                          : prev.filter((id) => id !== calendar.id),
                      )
                      if (!e.target.checked && defaultCalendar === calendar.id) {
                        setDefaultCalendar('gregorian')
                      }
                    }}
                  />
                  {calendar.name}
                </label>
              ))}
            </div>

            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label>{t('settings.timezone')}</Label>
              <OptionSelect
                value={timezone}
                options={timezoneOptions(timezone).map((zone) => ({ value: zone, label: zone }))}
                onChange={setTimezone}
                aria-label={t('settings.timezone')}
              />
            </div>

            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label>{t('settings.shell')}</Label>
              <Input value={shellTitle} onChange={(e) => setShellTitle(e.target.value)} />
            </div>

            <FormSection
              title={t('settings.defaults.heading')}
              description={t('settings.defaults.description')}
            >
              <div className="flex flex-col gap-1">
                <Label>{t('settings.defaults.theme')}</Label>
                <Select value={theme} onValueChange={(value) => setTheme(value as ThemeId)}>
                  <SelectTrigger aria-label={t('settings.defaults.theme')}>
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
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                  {t('settings.defaults.theme_hint')}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <Label>{t('settings.defaults.menu')}</Label>
                <OptionSelect
                  value={menuDisplay}
                  options={[
                    { value: 'top', label: t('shell.menu.display_top') },
                    { value: 'sidebar', label: t('shell.menu.display_sidebar') },
                  ]}
                  onChange={(value) => setMenuDisplay(value as MenuDisplay)}
                  aria-label={t('settings.defaults.menu')}
                />
                <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                  {t('settings.defaults.menu_hint')}
                </p>
              </div>
            </FormSection>

            <FormActions>
              <Button type="submit" disabled={saving}>
                {saving ? '…' : t('settings.save')}
              </Button>
            </FormActions>
          </form>
        </Card>
      ) : null}

      <KAppStatus />
    </>
  )
}
