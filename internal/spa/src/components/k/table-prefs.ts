import { useCallback, useEffect, useMemo, useState } from 'react'
import type { TableDensity } from '@/components/ui/table'

export type TablePrefs = {
  hidden: string[]
  widths: Record<string, number>
  density: TableDensity
}

const STORAGE_PREFIX = 'kaizengo:table-prefs:'

function storageKey(viewKey?: string): string {
  const trimmed = viewKey?.trim()
  return trimmed ? `${STORAGE_PREFIX}${trimmed}` : ''
}

function isDensity(value: unknown): value is TableDensity {
  return value === 'default' || value === 'compact' || value === 'comfortable'
}

function readPrefs(key: string, fallbackDensity: TableDensity): TablePrefs {
  const fallback: TablePrefs = { hidden: [], widths: {}, density: fallbackDensity }
  if (!key) return fallback
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<TablePrefs> | null
    if (!parsed || typeof parsed !== 'object') return fallback
    const hidden = Array.isArray(parsed.hidden)
      ? parsed.hidden.filter((entry): entry is string => typeof entry === 'string')
      : []
    const widths: Record<string, number> = {}
    if (parsed.widths && typeof parsed.widths === 'object') {
      for (const [columnKey, width] of Object.entries(parsed.widths)) {
        if (typeof width === 'number' && Number.isFinite(width) && width > 0) {
          widths[columnKey] = Math.round(width)
        }
      }
    }
    return {
      hidden,
      widths,
      density: isDensity(parsed.density) ? parsed.density : fallbackDensity,
    }
  } catch {
    return fallback
  }
}

/** Per-view table preferences persisted to localStorage (columns, widths, density). */
export function useTablePrefs(viewKey: string | undefined, defaultDensity: TableDensity = 'default') {
  const key = storageKey(viewKey)
  const [prefs, setPrefs] = useState<TablePrefs>(() => readPrefs(key, defaultDensity))
  const [activeKey, setActiveKey] = useState(key)

  if (activeKey !== key) {
    setActiveKey(key)
    setPrefs(readPrefs(key, defaultDensity))
  }

  useEffect(() => {
    if (!key) return
    try {
      localStorage.setItem(key, JSON.stringify(prefs))
    } catch {
      /* ignore quota */
    }
  }, [key, prefs])

  const toggleColumn = useCallback((columnKey: string) => {
    setPrefs((prev) => {
      const next = new Set(prev.hidden)
      if (next.has(columnKey)) next.delete(columnKey)
      else next.add(columnKey)
      return { ...prev, hidden: [...next] }
    })
  }, [])

  const setColumnWidth = useCallback((columnKey: string, widthPx: number | null) => {
    setPrefs((prev) => {
      const widths = { ...prev.widths }
      if (widthPx == null) delete widths[columnKey]
      else widths[columnKey] = Math.max(1, Math.round(widthPx))
      return { ...prev, widths }
    })
  }, [])

  const setColumnWidths = useCallback((widths: Record<string, number> | null) => {
    setPrefs((prev) => {
      const next: Record<string, number> = {}
      if (widths) {
        for (const [columnKey, width] of Object.entries(widths)) {
          if (Number.isFinite(width) && width > 0) next[columnKey] = Math.round(width)
        }
      }
      return { ...prev, widths: next }
    })
  }, [])

  const setDensity = useCallback((density: TableDensity) => {
    setPrefs((prev) => ({ ...prev, density }))
  }, [])

  const reset = useCallback(() => {
    setPrefs({ hidden: [], widths: {}, density: defaultDensity })
  }, [defaultDensity])

  const hidden = useMemo(() => new Set(prefs.hidden), [prefs.hidden])

  return {
    hidden,
    widths: prefs.widths,
    density: prefs.density,
    toggleColumn,
    setColumnWidth,
    setColumnWidths,
    setDensity,
    reset,
    hasCustomizations:
      prefs.hidden.length > 0 ||
      Object.keys(prefs.widths).length > 0 ||
      prefs.density !== defaultDensity,
  }
}
