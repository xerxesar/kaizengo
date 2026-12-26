import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal, X } from 'lucide-react'
import { Autocomplete } from '@/components/ui/autocomplete'
import {
  cleanRecordLabel,
  cn,
  getI18n,
  listModelRecords,
  registerFieldWidget,
  translateOr,
  type FieldWidgetProps,
} from '@/lib'

export const MINERALIZATION_LEVELS = ['v', 'v-l', 'l', 'l-h', 'h'] as const
export type MineralizationLevel = (typeof MINERALIZATION_LEVELS)[number]

type MineralizationEntry = {
  mineralId: string
  level: MineralizationLevel
}

type MineralOption = {
  id: string
  code: string
  name: string
  label: string
}

type LevelColor = {
  text: string
  bg: string
  border: string
}

const LEVEL_COLORS: Record<MineralizationLevel, LevelColor> = {
  v: {
    text: '#b91c1c',
    bg: 'rgba(220, 38, 38, 0.12)',
    border: 'rgba(220, 38, 38, 0.42)',
  },
  'v-l': {
    text: '#c2410c',
    bg: 'rgba(234, 88, 12, 0.12)',
    border: 'rgba(234, 88, 12, 0.42)',
  },
  l: {
    text: '#a16207',
    bg: 'rgba(202, 138, 4, 0.14)',
    border: 'rgba(202, 138, 4, 0.45)',
  },
  'l-h': {
    text: '#4d7c0f',
    bg: 'rgba(132, 204, 22, 0.14)',
    border: 'rgba(101, 163, 13, 0.45)',
  },
  h: {
    text: '#15803d',
    bg: 'rgba(22, 163, 74, 0.13)',
    border: 'rgba(22, 163, 74, 0.42)',
  },
}

let mineralsPromise: Promise<MineralOption[]> | null = null

function loadMinerals(): Promise<MineralOption[]> {
  if (!mineralsPromise) {
    mineralsPromise = listModelRecords('mines', 'mineral', ['id', 'code', 'name'], 'minesMinerals')
      .then((rows) =>
        rows
          .map((row) => {
            const id = String(row.id ?? '').trim()
            const code = cleanRecordLabel(row.code)
            const name = cleanRecordLabel(row.name)
            return { id, code, name, label: code || name || id }
          })
          .filter((mineral) => mineral.id),
      )
      .catch((error) => {
        mineralsPromise = null
        throw error
      })
  }
  return mineralsPromise
}

function useMinerals(): MineralOption[] {
  const [minerals, setMinerals] = useState<MineralOption[]>([])

  useEffect(() => {
    let alive = true
    void loadMinerals()
      .then((list) => {
        if (alive) setMinerals(list)
      })
      .catch(() => {
        /* leave the picker empty when the catalog cannot be loaded */
      })
    return () => {
      alive = false
    }
  }, [])

  return minerals
}

const OPTION_LEVEL_SEP = '::'

function parseLevelQuery(query: string): MineralizationLevel | null {
  const match = query.match(/^\s*(v-l|l-h|v|l|h)\s*\(/i)
  return match ? normalizeLevel(match[1]) : null
}

function splitOptionValue(value: string): { level: MineralizationLevel; mineralId: string } {
  const index = value.indexOf(OPTION_LEVEL_SEP)
  if (index <= 0) return { level: 'v', mineralId: value }
  return {
    level: normalizeLevel(value.slice(0, index)),
    mineralId: value.slice(index + OPTION_LEVEL_SEP.length).trim(),
  }
}

function normalizeLevel(raw: unknown): MineralizationLevel {
  const value = String(raw ?? '').trim().toLowerCase()
  return (MINERALIZATION_LEVELS as readonly string[]).includes(value)
    ? (value as MineralizationLevel)
    : 'v'
}

function parseEntries(raw: unknown): MineralizationEntry[] {
  let value = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const entries: MineralizationEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const mineralId = String(record.mineralId ?? record.mineral_id ?? '').trim()
    if (!mineralId || seen.has(mineralId)) continue
    seen.add(mineralId)
    entries.push({
      mineralId,
      level: normalizeLevel(
        record.level ?? record.observationLevel ?? record.observation_level,
      ),
    })
  }
  return entries
}

function formatSummary(
  entries: MineralizationEntry[],
  labelOf: (mineralId: string) => string,
): string {
  const groups = new Map<MineralizationLevel, string[]>()
  for (const entry of entries) {
    const label = labelOf(entry.mineralId)
    if (!label) continue
    const group = groups.get(entry.level) ?? []
    group.push(label)
    groups.set(entry.level, group)
  }
  return MINERALIZATION_LEVELS.flatMap((level) => {
    const labels = groups.get(level)
    return labels?.length ? [`${level}(${labels.join(',')})`] : []
  }).join(', ')
}

function parseSummaryGroups(
  value: unknown,
): Array<{ level: MineralizationLevel; text: string }> {
  const raw = String(value ?? '').trim()
  if (!raw) return []
  const pattern = /(v-l|l-h|v|l|h)\(([^)]+)\)/g
  const groups: Array<{ level: MineralizationLevel; text: string }> = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw)) !== null) {
    const level = normalizeLevel(match[1])
    groups.push({
      level,
      text: `${match[1]}(${match[2]})`,
    })
  }
  const rest = raw
    .replace(/(v-l|l-h|v|l|h)\(([^)]+)\)/g, '')
    .replace(/[,\s،]+/g, '')
  return groups.length && !rest ? groups : []
}

function levelText(level: MineralizationLevel): CSSProperties {
  return {
    color: LEVEL_COLORS[level].text,
    backgroundColor: LEVEL_COLORS[level].bg,
    borderColor: LEVEL_COLORS[level].border,
  }
}

function MineralizationChip(props: {
  level: MineralizationLevel
  children: string
  onRemove?: () => void
  removeLabel?: string
}) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 rounded-[var(--kg-radius-pill)] border px-2 py-0.5 text-xs font-medium"
      style={levelText(props.level)}
    >
      <span className="truncate">{props.children}</span>
      {props.onRemove ? (
        <button
          type="button"
          className="rounded-full p-0.5 opacity-70 hover:opacity-100"
          aria-label={props.removeLabel}
          onClick={(event) => {
            event.stopPropagation()
            props.onRemove?.()
          }}
        >
          <X className="h-3 w-3" aria-hidden />
        </button>
      ) : null}
    </span>
  )
}

function MineralizationWidget(props: FieldWidgetProps) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const minerals = useMinerals()
  const mineralById = useMemo(
    () => new Map(minerals.map((mineral) => [mineral.id, mineral])),
    [minerals],
  )
  const entries = useMemo(() => parseEntries(props.value), [props.value])
  const labelOf = useCallback(
    (mineralId: string) => mineralById.get(mineralId)?.label ?? mineralId,
    [mineralById],
  )
  const readOnly = Boolean(props.readOnly)

  const [open, setOpen] = useState(false)
  const [panelQuery, setPanelQuery] = useState('')
  const [inputQuery, setInputQuery] = useState('')
  const [panelRect, setPanelRect] = useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  function closePanel() {
    setPanelQuery('')
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    function onDocMouseDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (target.closest?.('[data-k-autocomplete-menu]')) return
      if (target.closest?.('[data-mineral-widget-button]')) return
      closePanel()
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open || !rootRef.current) {
      setPanelRect(null)
      return
    }
    function place() {
      const anchor = rootRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(Math.max(rect.width, 320), window.innerWidth - 16)
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8
      const openAbove = spaceBelow < 260 && spaceAbove > spaceBelow
      const maxHeight = Math.max(180, Math.min(360, openAbove ? spaceAbove : spaceBelow))
      setPanelRect(
        openAbove
          ? {
              left,
              width,
              maxHeight,
              bottom: window.innerHeight - rect.top + 4,
            }
          : {
              left,
              width,
              maxHeight,
              top: rect.bottom + 4,
            },
      )
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  const panelLevelQuery = parseLevelQuery(panelQuery)
  const inputLevelQuery = parseLevelQuery(inputQuery)
  const panelMineralOptions = useMemo(() => {
    const selected = new Set(entries.map((entry) => entry.mineralId))
    const available = minerals.filter((mineral) => !selected.has(mineral.id))
    if (panelLevelQuery) {
      return available.map((mineral) => {
        const label = `${panelLevelQuery}(${mineral.label})`
        const nameLabel = mineral.name ? `${panelLevelQuery}(${mineral.name})` : ''
        return {
          value: `${panelLevelQuery}${OPTION_LEVEL_SEP}${mineral.id}`,
          label,
          searchValues: [label, nameLabel, mineral.code, mineral.name, mineral.id].filter(Boolean),
        }
      })
    }
    return available.map((mineral) => ({
      value: mineral.id,
      label: mineral.code
        ? `${mineral.code}${mineral.name ? ` — ${mineral.name}` : ''}`
        : mineral.name || mineral.id,
      searchValues: [mineral.code, mineral.name, mineral.id].filter(Boolean),
    }))
  }, [entries, panelLevelQuery, minerals])

  const mainMineralOptions = useMemo(() => {
    const selected = new Set(entries.map((entry) => entry.mineralId))
    const available = minerals.filter((mineral) => !selected.has(mineral.id))
    if (inputLevelQuery) {
      return available.map((mineral) => {
        const label = `${inputLevelQuery}(${mineral.label})`
        const nameLabel = mineral.name ? `${inputLevelQuery}(${mineral.name})` : ''
        return {
          value: `${inputLevelQuery}${OPTION_LEVEL_SEP}${mineral.id}`,
          label,
          searchValues: [label, nameLabel, mineral.code, mineral.name, mineral.id].filter(Boolean),
        }
      })
    }
    return available.map((mineral) => ({
      value: `v${OPTION_LEVEL_SEP}${mineral.id}`,
      label: mineral.code
        ? `${mineral.code}${mineral.name ? ` — ${mineral.name}` : ''}`
        : mineral.name || mineral.id,
      searchValues: [mineral.code, mineral.name, mineral.id].filter(Boolean),
    }))
  }, [entries, inputLevelQuery, minerals])

  const selectedEntries = useMemo(
    () =>
      entries.map((entry) => ({
        value: `${entry.level}${OPTION_LEVEL_SEP}${entry.mineralId}`,
        label: `${entry.level}(${labelOf(entry.mineralId)})`,
      })),
    [entries, labelOf],
  )

  function commit(next: MineralizationEntry[]) {
    props.onChange?.(JSON.stringify(next))
    if (minerals.length) {
      props.setField?.('mineralizationSummary', formatSummary(next, labelOf))
    }
  }

  function addMineral(mineralId: string, level: MineralizationLevel = 'v') {
    const id = String(mineralId ?? '').trim()
    if (!id) return
    const existing = entries.find((entry) => entry.mineralId === id)
    if (existing) {
      commit(
        entries.map((entry) => (entry.mineralId === id ? { ...entry, level } : entry)),
      )
      return
    }
    commit([...entries, { mineralId: id, level }])
  }

  function pickMineral(value: string) {
    const picked = splitOptionValue(value)
    addMineral(picked.mineralId, picked.level)
  }

  function updateMainEntries(next: string | string[]) {
    const values = Array.isArray(next) ? next : next ? [next] : []
    const parsed: MineralizationEntry[] = []
    const indexByMineral = new Map<string, number>()
    for (const value of values) {
      const picked = splitOptionValue(value)
      if (!picked.mineralId) continue
      const existing = indexByMineral.get(picked.mineralId)
      const entry: MineralizationEntry = {
        mineralId: picked.mineralId,
        level: picked.level,
      }
      if (existing !== undefined) {
        parsed[existing] = entry
      } else {
        indexByMineral.set(picked.mineralId, parsed.length)
        parsed.push(entry)
      }
    }
    commit(parsed)
  }

  function setLevel(mineralId: string, level: MineralizationLevel) {
    commit(
      entries.map((entry) =>
        entry.mineralId === mineralId ? { ...entry, level } : entry,
      ),
    )
  }

  function removeMineral(mineralId: string) {
    commit(entries.filter((entry) => entry.mineralId !== mineralId))
  }

  if (readOnly) {
    if (!entries.length) {
      return <span className="text-sm text-[var(--kg-text-muted)]">—</span>
    }
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        {entries.map((entry) => (
          <MineralizationChip key={entry.mineralId} level={entry.level}>
            {`${entry.level}(${labelOf(entry.mineralId)})`}
          </MineralizationChip>
        ))}
      </span>
    )
  }

  const panel =
    open && panelRect
      ? createPortal(
          <div
            ref={panelRef}
            style={{
              position: 'fixed',
              top: panelRect.top,
              bottom: panelRect.bottom,
              left: panelRect.left,
              width: panelRect.width,
              maxHeight: panelRect.maxHeight,
              zIndex: 10060,
            }}
            className="flex flex-col overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] shadow-[var(--kg-shadow-lg)]"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                closePanel()
              }
            }}
          >
            <div className="border-b border-[var(--kg-border)] p-2">
              <Autocomplete
                options={panelMineralOptions}
                value=""
                candidateMode={panelLevelQuery ? 'shadow' : 'list'}
                onQueryChange={setPanelQuery}
                onChange={(next) =>
                  pickMineral(typeof next === 'string' ? next : next[0] ?? '')
                }
                placeholder={tr(
                  'mines.mineralization.search',
                  'Search or type v(Py)…',
                )}
                emptyText={tr('mines.mineralization.no_matches', 'No matches')}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {entries.length === 0 ? (
                <p className="px-1 py-2 text-sm text-[var(--kg-text-muted)]">
                  {tr('mines.mineralization.empty', 'No minerals selected')}
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {entries.map((entry) => {
                    const label = labelOf(entry.mineralId)
                    return (
                      <div
                        key={entry.mineralId}
                        className="flex flex-col gap-1.5 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate text-sm font-medium text-[var(--kg-text)]">
                            {label}
                          </span>
                          <button
                            type="button"
                            className="inline-flex shrink-0 items-center rounded-full p-0.5 text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
                            aria-label={tr('mines.mineralization.remove', 'Remove {name}').replace(
                              '{name}',
                              label,
                            )}
                            onClick={() => removeMineral(entry.mineralId)}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {MINERALIZATION_LEVELS.map((level) => {
                            const active = entry.level === level
                            const color = LEVEL_COLORS[level]
                            return (
                              <button
                                key={level}
                                type="button"
                                aria-pressed={active}
                                className={cn(
                                  'inline-flex h-6 items-center rounded-full border px-2 text-xs font-medium transition',
                                  active ? 'font-semibold' : 'hover:opacity-85',
                                )}
                                style={
                                  active
                                    ? {
                                        color: '#fff',
                                        backgroundColor: color.text,
                                        borderColor: color.text,
                                      }
                                    : levelText(level)
                                }
                                onClick={() => setLevel(entry.mineralId, level)}
                              >
                                {level}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <div ref={rootRef} className="relative w-full">
      <Autocomplete
        multiple
        options={mainMineralOptions}
        selectedOptions={selectedEntries}
        value={selectedEntries.map((entry) => entry.value)}
        onChange={updateMainEntries}
        candidateMode={inputLevelQuery ? 'shadow' : 'list'}
        onQueryChange={setInputQuery}
        placeholder={tr('mines.mineralization.placeholder', 'Type v(Py)…')}
        emptyText={tr('mines.mineralization.no_matches', 'No matches')}
        ariaLabel={props.field.label || tr('mines.field.mineralizationEntries', 'Mineralization')}
        chipStyle={(option) => levelText(splitOptionValue(option.value).level)}
        endAdornment={
          <button
            type="button"
            data-mineral-widget-button=""
            data-k-widget-control=""
            className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
            aria-label={tr('mines.mineralization.open', 'Edit mineralization levels')}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={(event) => {
              event.stopPropagation()
              if (open) closePanel()
              else setOpen(true)
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          </button>
        }
      />
      {panel}
    </div>
  )
}

function MineralizationSummaryWidget(props: FieldWidgetProps) {
  const groups = parseSummaryGroups(props.value)
  if (!groups.length) {
    const text = String(props.value ?? '').trim()
    return (
      <span className="text-sm text-[var(--kg-text-muted)]">{text || '—'}</span>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {groups.map((group, index) => (
        <span key={`${group.text}:${index}`} className="inline-flex items-center gap-1">
          <MineralizationChip level={group.level}>{group.text}</MineralizationChip>
          {index < groups.length - 1 ? (
            <span className="text-[var(--kg-text-muted)]">,</span>
          ) : null}
        </span>
      ))}
    </span>
  )
}

registerFieldWidget('mineralization', MineralizationWidget)
registerFieldWidget('mineralizationSummary', MineralizationSummaryWidget)
