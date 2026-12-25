import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { AlertCircle, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ModelField, ModelFormItem } from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { formItemStyle } from './form-span'
import { useUrlStringParam } from './url-state'
import { Button } from '@/components/ui/button'

/** URL search param storing the selected notebook tab (stable key, not index). */
const FORM_TAB_PARAM = 'tab'

function isFormBreak(html: string | null | undefined): boolean {
  const raw = html?.trim() ?? ''
  return /^br$/i.test(raw) || /^<br\s*\/?>$/i.test(raw)
}

type LayoutMode = 'grid' | 'col' | 'row'

export type FormLayoutOptions = {
  groupChrome?: boolean
  groupLabel?: (item: ModelFormItem) => string
  renderComponent?: (item: ModelFormItem) => ReactNode
  /** Field errors keyed by field key (group/tab error indicators). */
  fieldErrors?: Record<string, string>
  /** Field key to reveal in its notebook tab after a failed submit. */
  focusFieldKey?: string
}

function fieldKeysInItem(item: ModelFormItem): string[] {
  const keys: string[] = []
  if (item.kind === 'field' && item.fieldKey) keys.push(item.fieldKey)
  for (const child of item.children ?? []) keys.push(...fieldKeysInItem(child))
  return keys
}

function itemHasError(
  item: ModelFormItem,
  fieldErrors?: Record<string, string>,
): boolean {
  if (!fieldErrors) return false
  return fieldKeysInItem(item).some((key) => Boolean(fieldErrors[key]))
}

function FormGroupSection({
  title,
  chrome,
  fullWidth,
  stackClass,
  style,
  hasError,
  mode,
  className,
  children,
}: {
  title: string
  chrome: boolean
  fullWidth: boolean
  stackClass: string
  style: ReturnType<typeof formItemStyle>
  mode: LayoutMode
  hasError: boolean
  className?: string
  children: ReactNode
}) {
  const i18n = getI18n()
  const [open, setOpen] = useState(true)
  const [wasError, setWasError] = useState(false)
  const errorLabel = translateOr(i18n.t, ['k.form.tab_errors'], 'Contains errors')

  if (hasError !== wasError) {
    setWasError(hasError)
    if (hasError) setOpen(true)
  }

  return (
    <section
      className={cn(
        'kg-form-field kg-form-group flex min-w-0 flex-col gap-2',
        fullWidth ? 'max-w-none' : 'max-w-[48rem]',
        mode === 'row' ? 'flex-auto self-stretch' : 'w-full',
        chrome &&
          'rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3',
        className,
      )}
      style={style}
      data-form-mode={mode}
      data-width={fullWidth ? 'full' : 'compact'}
    >
      {title ? (
        <button
          type="button"
          className="flex w-full items-center gap-1.5 text-left"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronRight
            className={cn(
              'h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)] transition-transform',
              open && 'rotate-90',
            )}
            aria-hidden
          />
          <span className="text-xs font-semibold text-[var(--kg-text-secondary)]">{title}</span>
          {hasError ? (
            <AlertCircle
              className="h-3.5 w-3.5 shrink-0 text-[var(--kg-danger)]"
              aria-label={errorLabel}
            />
          ) : null}
        </button>
      ) : null}
      {open ? <div className={stackClass}>{children}</div> : null}
    </section>
  )
}

export function renderFormLayoutItems(
  items: ModelFormItem[],
  columns: number,
  fieldByKey: Map<string, ModelField>,
  renderField: (field: ModelField, columns: number, layoutMode: LayoutMode) => ReactNode,
  layoutMode: LayoutMode = 'grid',
  options?: FormLayoutOptions,
): ReactNode[] {
  const cols = Math.max(1, columns)
  return items.map((item, index) => {
    const key = `${item.kind}-${item.fieldKey ?? item.html ?? item.tag ?? index}-${index}`
    if (item.kind === 'row') {
      return (
        <div
          key={key}
          className={cn(
            'kg-form-row flex w-full min-w-0 flex-wrap items-start gap-x-[var(--kg-space-04)] gap-y-[var(--kg-space-03)]',
            item.class ?? undefined,
          )}
          style={formItemStyle(item.span, layoutMode)}
        >
          {renderFormLayoutItems(item.children ?? [], cols, fieldByKey, renderField, 'row', options)}
        </div>
      )
    }
    if (item.kind === 'col') {
      return (
        <div
          key={key}
          className={cn('flex w-full min-w-0 flex-col gap-3', item.class ?? undefined)}
          style={formItemStyle(item.span, layoutMode)}
        >
          {renderFormLayoutItems(item.children ?? [], cols, fieldByKey, renderField, 'col', options)}
        </div>
      )
    }
    if (item.kind === 'html') {
      if (!isFormBreak(item.html)) return null
      return (
        <div
          key={key}
          className={cn('col-span-full h-0', item.class ?? undefined)}
          style={{ gridColumn: '1 / -1' }}
          aria-hidden
        >
          <br />
        </div>
      )
    }
    if (item.kind === 'notebook') {
      return (
        <FormNotebook
          key={key}
          item={item}
          columns={cols}
          fieldByKey={fieldByKey}
          renderField={renderField}
          layoutMode={layoutMode}
          options={options}
        />
      )
    }
    if (item.kind === 'component' || (item.kind === 'tab' && item.componentView)) {
      return (
        <div
          key={key}
          className={cn('col-span-full w-full min-w-0', item.class ?? undefined)}
          style={{ gridColumn: '1 / -1' }}
        >
          {options?.renderComponent?.(item) ?? null}
        </div>
      )
    }
    if (item.kind === 'tab') {
      return null
    }
    if (item.kind === 'group') {
      const title = options?.groupLabel?.(item) ?? ''
      const innerMode: LayoutMode = 'col'
      const body = renderFormLayoutItems(
        item.children ?? [],
        cols,
        fieldByKey,
        renderField,
        innerMode,
        options,
      )
      const stackClass = 'flex w-full min-w-0 flex-col gap-3'
      const style = formItemStyle(item.span, layoutMode)
      return (
        <FormGroupSection
          key={key}
          title={title}
          chrome={Boolean(options?.groupChrome)}
          fullWidth={Boolean(item.fullWidth)}
          stackClass={stackClass}
          style={style}
          mode={layoutMode}
          hasError={itemHasError(item, options?.fieldErrors)}
          className={item.class ?? undefined}
        >
          {body}
        </FormGroupSection>
      )
    }
    if (item.kind === 'box') {
      const tag = item.tag?.toLowerCase() === 'span' ? 'span' : item.tag?.toLowerCase() === 'section' ? 'section' : 'div'
      const innerCols = item.columns && item.columns > 0 ? item.columns : cols
      const Tag = tag
      return (
        <Tag
          key={key}
          className={cn('min-w-0', item.class ?? undefined)}
          style={formItemStyle(item.span, layoutMode)}
        >
          <div
            className="kg-form-grid w-full"
            data-cols={innerCols}
            style={{ '--kg-form-cols': innerCols } as CSSProperties}
          >
            {renderFormLayoutItems(item.children ?? [], innerCols, fieldByKey, renderField, 'grid', options)}
          </div>
        </Tag>
      )
    }
    const field = item.fieldKey ? fieldByKey.get(item.fieldKey) : undefined
    if (!field) return null
    const mode = layoutMode === 'grid' ? 'grid' : layoutMode
    return (
      <div
        key={key}
        className={cn('kg-form-field min-w-0', item.class ?? undefined)}
        data-form-mode={mode}
        style={formItemStyle(item.span, mode)}
      >
        {renderField(field, cols, mode)}
      </div>
    )
  })
}

function notebookTabKeys(tabs: ModelFormItem[]): string[] {
  const used = new Map<string, number>()
  return tabs.map((tab, index) => {
    const raw =
      tab.labelKey?.trim() ||
      tab.component?.trim() ||
      tab.componentView?.trim() ||
      tab.label?.trim() ||
      ''
    const leaf = raw.includes('.') ? raw.slice(raw.lastIndexOf('.') + 1).trim() : raw
    const base = leaf.replace(/\s+/g, '-') || `tab-${index + 1}`
    const seen = used.get(base) ?? 0
    used.set(base, seen + 1)
    return seen === 0 ? base : `${base}-${seen + 1}`
  })
}

function notebookTabIndex(tabs: ModelFormItem[], keys: string[], raw: string): number {
  const value = raw.trim()
  if (!value) return 0
  const keyIndex = keys.indexOf(value)
  if (keyIndex >= 0) return keyIndex
  const rawIndex = tabs.findIndex(
    (tab) =>
      tab.labelKey?.trim() === value ||
      tab.component?.trim() === value ||
      tab.componentView?.trim() === value,
  )
  if (rawIndex >= 0) return rawIndex
  const numeric = Number(value)
  if (Number.isInteger(numeric) && numeric >= 0 && numeric < tabs.length) return numeric
  return 0
}

function FormNotebook({
  item,
  columns,
  fieldByKey,
  renderField,
  layoutMode,
  options,
}: {
  item: ModelFormItem
  columns: number
  fieldByKey: Map<string, ModelField>
  renderField: (field: ModelField, columns: number, layoutMode: LayoutMode) => ReactNode
  layoutMode: LayoutMode
  options?: FormLayoutOptions
}) {
  const i18n = getI18n()
  const idPrefix = useId()
  const tabs = useMemo(
    () => (item.children ?? []).filter((tab) => tab.kind === 'tab'),
    [item.children],
  )
  const tabKeys = useMemo(() => notebookTabKeys(tabs), [tabs])
  const [urlTab, setUrlTab] = useUrlStringParam(FORM_TAB_PARAM)
  const urlIndex = notebookTabIndex(tabs, tabKeys, urlTab)
  const [active, setActive] = useState(urlIndex)
  const [lastFocusKey, setLastFocusKey] = useState<string | undefined>(undefined)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const selectTab = useCallback(
    (index: number) => {
      setActive(index)
      setUrlTab(index === 0 ? '' : tabKeys[index] ?? '')
    },
    [setUrlTab, tabKeys],
  )

  useEffect(() => {
    setActive(urlIndex)
  }, [urlIndex, urlTab])

  const focusKey = options?.focusFieldKey
  useEffect(() => {
    if (!focusKey || focusKey === lastFocusKey) return
    setLastFocusKey(focusKey)
    const target = tabs.findIndex((tab) => fieldKeysInItem(tab).includes(focusKey))
    if (target >= 0) selectTab(target)
  }, [focusKey, lastFocusKey, selectTab, tabs])

  if (!tabs.length) return null

  const activeIndex = Math.min(Math.max(active, 0), tabs.length - 1)
  const tab = tabs[activeIndex]
  const labelFor = (t: ModelFormItem) => {
    const key = t.labelKey?.trim()
    if (key) return translateOr(i18n.t, [key], t.label?.trim() || '')
    return t.label?.trim() || ''
  }

  const body = tab
    ? tab.componentView
      ? options?.renderComponent?.(tab)
      : renderFormLayoutItems(
          tab.children ?? [],
          columns,
          fieldByKey,
          renderField,
          layoutMode,
          options,
        )
    : null

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
    let next = -1
    if (event.key === 'ArrowRight') next = (index + (rtl ? -1 : 1) + tabs.length) % tabs.length
    else if (event.key === 'ArrowLeft') next = (index + (rtl ? 1 : -1) + tabs.length) % tabs.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tabs.length - 1
    if (next < 0) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        selectTab(index)
      }
      return
    }
    event.preventDefault()
    selectTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className={cn('col-span-full w-full min-w-0', item.class ?? undefined)} style={{ gridColumn: '1 / -1' }}>
      <div
        role="tablist"
        className="flex flex-wrap gap-1 border-b border-[var(--kg-border)] px-1 pt-1"
      >
        {tabs.map((entry, index) => {
          const title = labelFor(entry)
          const selected = index === activeIndex
          const hasError = itemHasError(entry, options?.fieldErrors)
          return (
            <Button
              key={`${title}-${index}`}
              ref={(node) => {
                tabRefs.current[index] = node
              }}
              id={`${idPrefix}-tab-${index}`}
              type="button"
              role="tab"
              size="sm"
              variant={selected ? 'secondary' : 'ghost'}
              aria-selected={selected}
              aria-controls={`${idPrefix}-panel-${index}`}
              tabIndex={selected ? 0 : -1}
              className={cn(
                'rounded-b-none border-b-2',
                selected
                  ? 'border-[var(--kg-primary)] font-semibold'
                  : 'border-transparent',
              )}
              onClick={() => selectTab(index)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {title || `Tab ${index + 1}`}
              {hasError ? (
                <AlertCircle
                  className="h-3.5 w-3.5 text-[var(--kg-danger)]"
                  aria-label={translateOr(i18n.t, ['k.form.tab_errors'], 'Contains errors')}
                />
              ) : null}
            </Button>
          )
        })}
      </div>
      <div
        role="tabpanel"
        id={`${idPrefix}-panel-${activeIndex}`}
        aria-labelledby={`${idPrefix}-tab-${activeIndex}`}
        className="min-h-0 overflow-visible py-3"
      >
        {body}
      </div>
    </div>
  )
}
