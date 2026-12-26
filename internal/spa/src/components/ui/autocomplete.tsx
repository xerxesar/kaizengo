import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export type AutocompleteOption = {
  value: string
  label: string
  disabled?: boolean
  /** Ordered values used for matching and shadow completion. Defaults to [label]. */
  searchValues?: string[]
}

export type AutocompleteCandidateMode = 'shadow' | 'list'

export type AutocompleteProps = {
  options: AutocompleteOption[]
  value?: string | string[] | null
  onChange?: (value: string | string[]) => void
  multiple?: boolean
  /** Inline ghost completion (`shadow`) or candidate panel below the input (`list`). */
  candidateMode?: AutocompleteCandidateMode
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  ariaLabel?: string
  ariaDescribedBy?: string
  id?: string
  className?: string
  compact?: boolean
  /** Keep typed text that is not in `options` (single value or chip). */
  allowCustom?: boolean
  /** When false, `options` are assumed to be filtered by the caller (server search). */
  filterLocally?: boolean
  loading?: boolean
  emptyText?: string
  loadingText?: string
  clearable?: boolean
  clearLabel?: string
  removeLabel?: (label: string) => string
  /** Optional control rendered at the end inside the input box (e.g. details button). */
  endAdornment?: ReactNode
  /** Optional inline style for selected chips in multiple mode. */
  chipStyle?: (option: AutocompleteOption) => CSSProperties | undefined
  /** Additional selected options used for chip/single-value labels outside `options`. */
  selectedOptions?: AutocompleteOption[]
  onQueryChange?: (query: string) => void
  onOpenChange?: (open: boolean) => void
  renderFooter?: (query: string) => ReactNode
  resetKey?: string | number
}

function asValues(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) return value.map(String).filter((item) => item !== '')
  if (value == null || value === '') return []
  return [String(value)]
}

function optionSearchValues(option: AutocompleteOption): string[] {
  const explicit = (option.searchValues ?? [])
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
  if (explicit.length) return explicit
  const label = option.label.trim()
  return label ? [label] : []
}

function matchesNeedle(option: AutocompleteOption, needle: string): boolean {
  return optionSearchValues(option).some((value) => value.toLowerCase().includes(needle))
}

function startsWithNeedle(option: AutocompleteOption, needle: string): boolean {
  return optionSearchValues(option).some((value) => value.toLowerCase().startsWith(needle))
}

function completionSuffix(option: AutocompleteOption, query: string): string {
  const lowered = query.toLowerCase()
  for (const value of optionSearchValues(option)) {
    if (value.toLowerCase().startsWith(lowered)) return value.slice(query.length)
  }
  return ''
}

/**
 * Text input with keyboard autocomplete.
 * Selected values render as chips inside the control (multiple mode).
 * Candidates are shown either as inline ghost text (`shadow`) or a list (`list`);
 * Tab, Enter, and Space apply the active candidate.
 */
export function Autocomplete({
  options,
  value,
  onChange,
  multiple = false,
  candidateMode = 'list',
  placeholder,
  disabled = false,
  invalid = false,
  ariaLabel,
  ariaDescribedBy,
  id,
  className,
  compact = false,
  allowCustom = false,
  filterLocally = true,
  loading = false,
  emptyText = 'No matches',
  loadingText = 'Loading…',
  clearable = false,
  clearLabel = 'Clear',
  removeLabel,
  endAdornment,
  chipStyle,
  selectedOptions,
  onQueryChange,
  onOpenChange,
  renderFooter,
  resetKey,
}: AutocompleteProps) {
  const listboxId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const openRef = useRef(false)
  const finishRef = useRef<() => void>(() => {})

  const [open, setOpenState] = useState(false)
  const [query, setQuery] = useState('')
  const [typed, setTyped] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [navigated, setNavigated] = useState(false)
  const [menuRect, setMenuRect] = useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)

  const selectedValues = useMemo(() => asValues(value), [value])
  const optionByValue = useMemo(() => {
    const map = new Map<string, AutocompleteOption>()
    for (const option of selectedOptions ?? []) map.set(option.value, option)
    for (const option of options) map.set(option.value, option)
    return map
  }, [options, selectedOptions])
  const selectedResolved = useMemo(
    () =>
      selectedValues.map(
        (item) => optionByValue.get(item) ?? { value: item, label: item },
      ),
    [selectedValues, optionByValue],
  )
  const singleLabel = selectedResolved[0]?.label ?? ''

  const needle = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!filterLocally || !needle) return options
    return options.filter((option) => matchesNeedle(option, needle))
  }, [options, filterLocally, needle])

  const shadowCandidates = useMemo(() => {
    if (!needle) return []
    const source = filterLocally ? filtered : options.filter((o) => matchesNeedle(o, needle))
    return source.filter((option) => startsWithNeedle(option, needle))
  }, [filtered, filterLocally, needle, options])

  const activeOptions = candidateMode === 'shadow' ? shadowCandidates : filtered
  const maxIndex = activeOptions.length - 1
  const effectiveIndex =
    activeIndex >= 0
      ? Math.min(activeIndex, Math.max(0, maxIndex))
      : candidateMode === 'shadow' && needle
        ? 0
        : -1
  const activeOption = effectiveIndex >= 0 ? activeOptions[effectiveIndex] : undefined
  const canApply = Boolean(activeOption && !activeOption.disabled) && (Boolean(needle) || navigated)
  const suffix =
    candidateMode === 'shadow' && activeOption ? completionSuffix(activeOption, query) : ''

  const displayValue = multiple
    ? query
    : typed
      ? query
      : singleLabel || (allowCustom ? selectedValues[0] ?? '' : '')

  function changeOpen(next: boolean) {
    if (openRef.current === next) return
    openRef.current = next
    setOpenState(next)
    onOpenChange?.(next)
  }

  function resetQuery(notify = true) {
    setQuery('')
    setTyped(false)
    setActiveIndex(-1)
    setNavigated(false)
    if (notify) onQueryChange?.('')
  }

  useEffect(() => {
    if (resetKey == null) return
    resetQuery(false)
  }, [resetKey])

  const lastSingleValue = useRef(selectedValues[0] ?? '')
  useEffect(() => {
    if (multiple) return
    const next = selectedValues[0] ?? ''
    if (next === lastSingleValue.current) return
    lastSingleValue.current = next
    resetQuery(false)
    changeOpen(false)
  }, [multiple, selectedValues])

  function acceptOption(option: AutocompleteOption) {
    if (option.disabled) return
    if (multiple) {
      if (!selectedValues.includes(option.value)) {
        onChange?.([...selectedValues, option.value])
      }
      const wasShadow = candidateMode === 'shadow'
      resetQuery()
      changeOpen(!wasShadow)
      inputRef.current?.focus()
      return
    }
    onChange?.(option.value)
    resetQuery()
    changeOpen(false)
    inputRef.current?.focus()
  }

  function acceptCustom() {
    const raw = query.trim()
    if (!raw) return
    const exact = options.find(
      (option) =>
        option.label.toLowerCase() === raw.toLowerCase() ||
        option.value.toLowerCase() === raw.toLowerCase(),
    )
    if (exact) {
      acceptOption(exact)
      return
    }
    if (multiple) {
      if (!selectedValues.includes(raw)) onChange?.([...selectedValues, raw])
      resetQuery()
      changeOpen(true)
    } else {
      onChange?.(raw)
      resetQuery()
      changeOpen(false)
    }
    inputRef.current?.focus()
  }

  function removeValue(item: string) {
    if (multiple) {
      onChange?.(selectedValues.filter((current) => current !== item))
    } else {
      onChange?.('')
      resetQuery()
      changeOpen(false)
    }
    inputRef.current?.focus()
  }

  function finishWithoutSelection() {
    if (allowCustom && query.trim()) {
      acceptCustom()
    } else {
      resetQuery()
      changeOpen(false)
    }
  }

  finishRef.current = finishWithoutSelection

  useEffect(() => {
    if (!open) return
    function onDocMouseDown(event: MouseEvent) {
      const target = event.target as Node | null
      if (!target) return
      if (rootRef.current?.contains(target)) {
        if ((target as HTMLElement).closest?.('[data-autocomplete-end]')) {
          finishRef.current()
        }
        return
      }
      if (menuRef.current?.contains(target)) return
      if (rootRef.current?.contains(document.activeElement)) return
      finishRef.current()
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open || candidateMode !== 'list' || !rootRef.current) {
      setMenuRect(null)
      return
    }
    function place() {
      const anchor = rootRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const width = Math.max(rect.width, 220)
      const maxLeft = Math.max(8, window.innerWidth - width - 8)
      const left = Math.max(8, Math.min(rect.left, maxLeft))
      const spaceBelow = window.innerHeight - rect.bottom - 8
      const spaceAbove = rect.top - 8
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow
      const maxHeight = Math.max(120, Math.min(256, openAbove ? spaceAbove : spaceBelow))
      setMenuRect(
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
  }, [open, candidateMode, filtered.length, loading])

  function openList() {
    if (disabled) return
    changeOpen(true)
  }

  function handleFocus() {
    if (disabled) return
    openList()
    if (!multiple) {
      resetQuery()
      window.requestAnimationFrame(() => inputRef.current?.select())
    }
  }

  function handleInputChange(next: string) {
    setTyped(true)
    setQuery(next)
    setActiveIndex(next.trim() ? 0 : -1)
    setNavigated(false)
    changeOpen(true)
    onQueryChange?.(next)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = activeOptions.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!count) return
      event.preventDefault()
      openList()
      setNavigated(true)
      setActiveIndex((current) => {
        if (current < 0) return event.key === 'ArrowDown' ? 0 : count - 1
        if (event.key === 'ArrowDown') return current >= count - 1 ? 0 : current + 1
        return current <= 0 ? count - 1 : current - 1
      })
      return
    }
    if (event.key === 'Tab') {
      if (canApply && activeOption) {
        event.preventDefault()
        acceptOption(activeOption)
      }
      return
    }
    if (event.key === 'Enter') {
      if (canApply && activeOption) {
        event.preventDefault()
        acceptOption(activeOption)
        return
      }
      if (allowCustom && query.trim()) {
        event.preventDefault()
        acceptCustom()
        return
      }
      if (open && query.trim()) event.preventDefault()
      return
    }
    if (event.key === ' ') {
      if (canApply && activeOption && query.trim()) {
        event.preventDefault()
        acceptOption(activeOption)
      }
      return
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        event.stopPropagation()
        resetQuery()
        changeOpen(false)
      }
      return
    }
    if (event.key === 'Backspace' && multiple && query === '' && selectedValues.length) {
      event.preventDefault()
      removeValue(selectedValues[selectedValues.length - 1])
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget as Node | null
    if (next && rootRef.current?.contains(next)) return
    finishWithoutSelection()
  }

  const showListMenu = open && candidateMode === 'list'

  useEffect(() => {
    if (!showListMenu || effectiveIndex < 0) return
    const option = menuRef.current?.querySelectorAll<HTMLElement>('button[role="option"]')[
      effectiveIndex
    ]
    option?.scrollIntoView({ block: 'nearest' })
  }, [showListMenu, effectiveIndex])

  const menu =
    showListMenu && menuRect
      ? createPortal(
          <div
            ref={menuRef}
            data-k-autocomplete-menu=""
            style={{
              position: 'fixed',
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
              maxHeight: menuRect.maxHeight,
              zIndex: 10080,
            }}
            className="flex flex-col overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] shadow-[var(--kg-shadow-lg)]"
            onMouseDown={(event) => event.preventDefault()}
          >
            <ul
              id={listboxId}
              role="listbox"
              className="min-h-0 flex-1 overflow-auto py-1"
              aria-label={ariaLabel}
            >
              {loading ? (
                <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">{loadingText}</li>
              ) : activeOptions.length === 0 ? (
                <li className="px-3 py-2 text-sm text-[var(--kg-text-muted)]">{emptyText}</li>
              ) : (
                activeOptions.map((option, index) => {
                  const selected = selectedValues.includes(option.value)
                  const highlighted = index === effectiveIndex
                  return (
                    <li key={`${option.value}:${index}`}>
                      <button
                        id={`${listboxId}-opt-${index}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={option.disabled}
                        className={cn(
                          'flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--kg-text)] outline-none hover:bg-[var(--kg-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50',
                          highlighted && 'bg-[var(--kg-surface-hover)]',
                          selected && 'font-semibold text-[var(--kg-primary)]',
                        )}
                        onMouseEnter={() => {
                          setActiveIndex(index)
                          setNavigated(true)
                        }}
                        onClick={() => acceptOption(option)}
                      >
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
                      </button>
                    </li>
                  )
                })
              )}
            </ul>
            {renderFooter ? (
              <div className="border-t border-[var(--kg-border)] p-1">
                {renderFooter(query)}
              </div>
            ) : null}
          </div>,
          document.body,
        )
      : null

  const showClear =
    clearable && !disabled && selectedValues.length > 0 && !multiple && !typed

  return (
    <div ref={rootRef} className={cn('relative w-full', className)} onBlur={handleBlur}>
      <div
        className={cn(
          'kg-control kg-autocomplete-control flex w-full cursor-text flex-wrap items-center gap-1',
          compact
            ? 'min-h-8 px-2 py-0.5'
            : 'min-h-[var(--kg-control-height)] px-3 py-1',
          disabled && 'cursor-not-allowed bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]',
        )}
        aria-invalid={invalid || undefined}
        aria-disabled={disabled || undefined}
        onClick={(event) => {
          if (disabled) return
          const target = event.target as HTMLElement
          if (target.closest('button')) return
          inputRef.current?.focus()
        }}
      >
        {multiple
          ? selectedResolved.map((item) => (
              <span
                key={item.value}
                className="inline-flex max-w-full items-center gap-1 rounded-[var(--kg-radius-pill)] border border-transparent bg-[var(--kg-info-bg)] px-2 py-0.5 text-xs font-medium text-[var(--kg-info)]"
                style={chipStyle?.(item)}
              >
                <span className="max-w-[12rem] truncate">{item.label}</span>
                <button
                  type="button"
                  className="rounded-full p-0.5 opacity-70 hover:opacity-100 disabled:cursor-not-allowed"
                  disabled={disabled}
                  aria-label={
                    removeLabel ? removeLabel(item.label) : `Remove ${item.label}`
                  }
                  onClick={(event) => {
                    event.stopPropagation()
                    removeValue(item.value)
                  }}
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </span>
            ))
          : null}

        <div className="relative flex min-w-0 flex-1 items-center">
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            className={cn(
              'relative z-10 w-full min-w-0 border-0 bg-transparent p-0 text-sm leading-5 text-[var(--kg-text)] outline-none placeholder:text-[var(--kg-text-muted)] disabled:cursor-not-allowed',
              compact ? 'h-6' : 'h-7',
            )}
            value={displayValue}
            placeholder={multiple && selectedValues.length > 0 ? '' : placeholder}
            disabled={disabled}
            aria-label={ariaLabel}
            aria-describedby={ariaDescribedBy}
            aria-invalid={invalid || undefined}
            aria-expanded={open}
            aria-controls={showListMenu ? listboxId : undefined}
            aria-activedescendant={
              showListMenu && activeOption && effectiveIndex >= 0
                ? `${listboxId}-opt-${effectiveIndex}`
                : undefined
            }
            aria-autocomplete={candidateMode === 'shadow' ? 'inline' : 'list'}
            autoComplete="off"
            spellCheck={false}
            onFocus={handleFocus}
            onChange={(event) => handleInputChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          {candidateMode === 'shadow' && suffix ? (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute inset-0 z-0 flex items-center overflow-hidden whitespace-pre text-sm leading-5 text-[var(--kg-text-muted)]',
              )}
            >
              <span className="invisible">{query}</span>
              <span>{suffix}</span>
            </span>
          ) : null}
        </div>

        {showClear ? (
          <button
            type="button"
            className="inline-flex shrink-0 items-center rounded-full p-0.5 text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
            aria-label={clearLabel}
            onClick={(event) => {
              event.stopPropagation()
              removeValue(selectedValues[0])
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        ) : null}

        {endAdornment ? (
          <span data-autocomplete-end="" className="inline-flex shrink-0 items-center">
            {endAdornment}
          </span>
        ) : null}
      </div>
      {menu}
    </div>
  )
}
