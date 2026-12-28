'use client'

export type LanguageTranslation = {
  locale: string
  path: string
  title?: string | null
  kind?: string | null
}

/**
 * Locale switcher for multi-language websites. Shows locales configured on the
 * site and lets the host app navigate to the current page's translation when
 * one exists.
 */
export function LanguageSwitcher({
  locales,
  currentLocale,
  translations = [],
  onSelect,
}: {
  locales: string[]
  currentLocale: string
  translations?: LanguageTranslation[]
  onSelect: (locale: string) => void
}) {
  const options = locales.length ? locales : [currentLocale]
  if (options.length <= 1) return null
  const translated = new Set(translations.map((t) => t.locale.toLowerCase()))
  return (
    <label className="language-switch">
      <span className="sr-only">Language</span>
      <select
        className="locale-select"
        aria-label="Language"
        value={currentLocale}
        onChange={(event) => onSelect(event.target.value)}
      >
        {options.map((loc) => (
          <option key={loc} value={loc}>
            {loc.toUpperCase()}
            {translated.has(loc.toLowerCase()) ? '' : ' ·'}
          </option>
        ))}
      </select>
    </label>
  )
}
