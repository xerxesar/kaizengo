import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { ModelField, ModelFormItem } from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { formItemStyle } from './form-span'
import { Button } from '@/components/ui/button'

function isFormBreak(html: string | null | undefined): boolean {
  const raw = html?.trim() ?? ''
  return /^br$/i.test(raw) || /^<br\s*\/?>$/i.test(raw)
}

type LayoutMode = 'grid' | 'col' | 'row'

export type FormLayoutOptions = {
  groupChrome?: boolean
  groupLabel?: (item: ModelFormItem) => string
  renderComponent?: (item: ModelFormItem) => ReactNode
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
          className="flex w-full min-w-0 flex-wrap items-start gap-x-5 gap-y-4"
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
          className="flex w-full min-w-0 flex-col gap-4"
          style={formItemStyle(item.span, layoutMode)}
        >
          {renderFormLayoutItems(item.children ?? [], cols, fieldByKey, renderField, 'col', options)}
        </div>
      )
    }
    if (item.kind === 'html') {
      if (!isFormBreak(item.html)) return null
      return (
        <div key={key} className="col-span-full h-0" style={{ gridColumn: '1 / -1' }} aria-hidden>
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
        <div key={key} className="col-span-full w-full min-w-0" style={{ gridColumn: '1 / -1' }}>
          {options?.renderComponent?.(item) ?? null}
        </div>
      )
    }
    if (item.kind === 'tab') {
      return null
    }
    if (item.kind === 'group') {
      const title = options?.groupLabel?.(item) ?? ''
      const innerMode: LayoutMode = layoutMode === 'grid' ? 'col' : layoutMode
      const body = renderFormLayoutItems(
        item.children ?? [],
        cols,
        fieldByKey,
        renderField,
        innerMode,
        options,
      )
      const stackGap = innerMode === 'row' ? 'gap-x-5 gap-y-4' : 'gap-4'
      const stackClass =
        innerMode === 'row'
          ? cn('flex w-full min-w-0 flex-wrap items-start', stackGap)
          : cn('flex w-full min-w-0 flex-col', stackGap)
      if (!options?.groupChrome) {
        return (
          <section key={key} className="flex w-full flex-col gap-4">
            {title ? <h3 className="text-xs font-semibold text-[var(--kg-text-secondary)]">{title}</h3> : null}
            <div className={stackClass}>{body}</div>
          </section>
        )
      }
      return (
        <section
          key={key}
          className="flex w-full flex-col gap-4 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4"
          style={formItemStyle(item.span, layoutMode)}
        >
          {title ? (
            <h3 className="text-xs font-semibold text-[var(--kg-text-secondary)]">{title}</h3>
          ) : null}
          <div className={stackClass}>{body}</div>
        </section>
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
            className="grid w-full gap-x-5 gap-y-4"
            style={{ gridTemplateColumns: `repeat(${innerCols}, minmax(0, 1fr))` }}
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
      <div key={key} className="min-w-0" style={formItemStyle(item.span, mode)}>
        {renderField(field, cols, mode)}
      </div>
    )
  })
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
  const tabs = (item.children ?? []).filter((tab) => tab.kind === 'tab')
  const [active, setActive] = useState(0)
  const tab = tabs[active]
  if (!tabs.length) return null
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
  return (
    <div className="col-span-full w-full min-w-0 border-b border-[var(--kg-border)]" style={{ gridColumn: '1 / -1' }}>
      <div className="flex flex-wrap gap-1 border-b border-[var(--kg-border)] px-1 pt-1">
        {tabs.map((t, index) => {
          const title = labelFor(t)
          return (
            <Button
              key={`${title}-${index}`}
              type="button"
              size="sm"
              variant={index === active ? 'secondary' : 'ghost'}
              className="rounded-b-none"
              onClick={() => setActive(index)}
            >
              {title || `Tab ${index + 1}`}
            </Button>
          )
        })}
      </div>
      <div className="min-h-0 overflow-visible py-4">{body}</div>
    </div>
  )
}