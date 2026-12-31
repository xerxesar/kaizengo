import { useEffect, useState } from 'react'

/** Mobile breakpoint shared by shell overlays, tables and collection defaults. */
export const MOBILE_QUERY = '(max-width: 767px)'
/** Tablet/compact breakpoint used for stacked layouts and non-resizable grids. */
export const COMPACT_LAYOUT_QUERY = '(max-width: 1023px)'

function readMediaQuery(query: string): boolean {
  return typeof window !== 'undefined' ? window.matchMedia(query).matches : false
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => readMediaQuery(query))

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia(query)
    const onChange = () => setMatches(media.matches)
    onChange()
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [query])

  return matches
}

/** True on phone-sized viewports (`<= 767px`). */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY)
}
