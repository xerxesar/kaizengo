import { Fragment, type ReactElement } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import type { KContextMenuItem } from './context-menu'

export function renderKContextMenuItems(items: KContextMenuItem[]): React.ReactNode {
  const i18n = getI18n()
  const visible = items.filter((item) => !item.hidden)
  if (!visible.length) return null

  return (
    <ContextMenuContent>
      {visible.map((item, index) => {
        const label =
          item.labelKey != null
            ? translateOr(i18n.t, [item.labelKey], item.label ?? item.labelKey)
            : (item.label ?? '')
        return (
          <Fragment key={item.id ?? item.labelKey ?? `${label}-${index}`}>
            {item.separatorBefore ? <ContextMenuSeparator /> : null}
            <ContextMenuItem
              disabled={item.disabled}
              className={item.destructive ? 'text-[var(--kg-danger)]' : undefined}
              onSelect={() => {
                void item.onSelect()
              }}
            >
              {label}
            </ContextMenuItem>
          </Fragment>
        )
      })}
    </ContextMenuContent>
  )
}

type KContextMenuProps = {
  items: KContextMenuItem[]
  children: ReactElement
}

/** Wrap a row/node trigger; omit when there are no visible items. */
export function KContextMenu({ items, children }: KContextMenuProps) {
  const menu = renderKContextMenuItems(items)
  if (!menu) return children

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      {menu}
    </ContextMenu>
  )
}