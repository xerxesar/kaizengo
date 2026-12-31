import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react'
import { ChevronDownIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { t } from '@/lib/i18n-context'
import { useI18nLocale } from '@/lib/i18n-runtime'
import { getLayoutRegistry, inferAppName } from '@/lib/layout-context'
import { fetchAppMenus } from '@/lib/menu-client'
import { useMenuDisplay } from '@/lib/menu-display'
import { useMenuPaneOpen } from '@/lib/menu-pane'
import {
  currentAppRoute,
  currentMenuPage,
  formScreenFromFormPage,
  menuItemHref,
  menuPagePath,
  menuRouteOf,
  modelFromModelPage,
  navigateApp,
  onSpaLinkClick,
  resolveMenuSelection,
} from '@/lib/menu-route'
import { humanizeLabel } from '@/lib/labels'
import { useIsMobile } from '@/lib/media-query'
import { cn } from '@/lib/utils'
import { menubarLinkClass } from '@/lib/styles/classes'
import type { MenuItem } from '@/lib/types'
import { flattenMenuItems, isPlaceholderMenu } from '@/lib/menu'
import { useKeymapAction } from '@/lib/keymap'

type Props = {
  app?: string
  label?: string
  when?: boolean
  refreshRevision?: number
}

function menuLabel(item: MenuItem): string {
  const key = item.labelKey?.trim()
  if (key) {
    const translated = t(key)
    if (translated !== key) return translated
  }
  return item.label
}

function hasActiveDescendant(item: MenuItem, active: string): boolean {
  if (item.id === active) return true
  return (item.children ?? []).some((child) => hasActiveDescendant(child, active))
}

/** Menu ids from the root down to the active item (inclusive). */
function menuPathTo(items: MenuItem[], active: string): string[] {
  for (const item of items) {
    if (item.id === active) return [item.id]
    if (item.children?.length) {
      const nested = menuPathTo(item.children, active)
      if (nested.length) return [item.id, ...nested]
    }
  }
  return []
}

function MenuNodes({
  nodes,
  depth = 0,
  app,
  active,
  onSelectItem,
}: {
  nodes: MenuItem[]
  depth?: number
  app: string
  active: string
  onSelectItem: () => void
}) {
  return (
    <>
      {nodes.map((node) => {
        const isLeaf = !node.children?.length
        if (isLeaf) {
          if (isPlaceholderMenu(node)) {
            return (
              <DropdownMenuItem
                key={node.id}
                disabled
                style={{ paddingLeft: `calc(1rem + ${depth} * 1rem)` }}
              >
                {menuLabel(node)}
              </DropdownMenuItem>
            )
          }
          return (
            <DropdownMenuItem
              key={node.id}
              asChild
              className={cn(active === node.id && 'font-semibold text-[var(--kg-primary)]')}
              style={{ paddingLeft: `calc(1rem + ${depth} * 1rem)` }}
              onKeyDown={(e) => {
                if (e.key === ' ') {
                  e.preventDefault()
                  e.stopPropagation()
                  navigateApp(menuItemHref(app, node))
                }
              }}
            >
              <a
                href={menuItemHref(app, node)}
                onClick={(e) => {
                  onSpaLinkClick(e)
                  onSelectItem()
                }}
              >
                {menuLabel(node)}
              </a>
            </DropdownMenuItem>
          )
        }
        return (
          <div key={node.id} className="py-1">
            <DropdownMenuLabel style={{ paddingLeft: `calc(1rem + ${depth} * 1rem)` }}>
              {menuLabel(node)}
            </DropdownMenuLabel>
            <MenuNodes
              nodes={node.children ?? []}
              depth={depth + 1}
              app={app}
              active={active}
              onSelectItem={onSelectItem}
            />
          </div>
        )
      })}
    </>
  )
}

type MenuBarProps = {
  app: string
  items: MenuItem[]
  active: string
  label?: string
  navRef: RefObject<HTMLElement | null>
  openId: string | null
  setOpenId: Dispatch<SetStateAction<string | null>>
  onRestoreFocus: () => boolean
  restoreOnCloseRef: RefObject<boolean>
}

function MenuBar({
  app,
  items = [],
  active = '',
  label,
  navRef,
  openId,
  setOpenId,
  onRestoreFocus,
  restoreOnCloseRef,
}: MenuBarProps) {
  function topElements(): HTMLElement[] {
    const nav = navRef.current
    if (!nav) return []
    return Array.from(nav.querySelectorAll<HTMLElement>('[data-kg-menu-top]'))
  }

  function topElementFor(id: string): HTMLElement | null {
    const nav = navRef.current
    if (!nav) return null
    return nav.querySelector<HTMLElement>(`[data-kg-menu-top="${CSS.escape(id)}"]`)
  }

  function focusTopAt(index: number): void {
    const els = topElements()
    if (!els.length) return
    const next = els[((index % els.length) + els.length) % els.length]
    next?.focus()
  }

  function focusTopId(id: string): void {
    topElementFor(id)?.focus()
  }

  function activateTop(item: MenuItem): void {
    if (isPlaceholderMenu(item)) return
    if (item.children?.length) {
      setOpenId(item.id)
      focusTopId(item.id)
      return
    }
    topElementFor(item.id)?.click()
  }

  function jumpToTopNumber(index: number): boolean {
    const item = items[index]
    if (!item || isPlaceholderMenu(item)) return false
    activateTop(item)
    return true
  }

  function openNextTopFolder(fromId: string): void {
    const idx = items.findIndex((item) => item.id === fromId)
    if (idx < 0) return
    for (let step = 1; step <= items.length; step++) {
      const candidate = items[(idx + step) % items.length]
      if (!candidate || isPlaceholderMenu(candidate)) continue
      if (candidate.children?.length) {
        setOpenId(candidate.id)
        requestAnimationFrame(() => focusTopId(candidate.id))
      } else {
        setOpenId(null)
        requestAnimationFrame(() => focusTopId(candidate.id))
      }
      return
    }
  }

  function isNumberJump(e: ReactKeyboardEvent): number | null {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null
    const match = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? '')
    if (match) return Number(match[1]) - 1
    if (e.key.length !== 1 || e.key < '1' || e.key > '9') return null
    return Number(e.key) - 1
  }

  function onNavKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if (e.defaultPrevented) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!onRestoreFocus()) (document.activeElement as HTMLElement | null)?.blur()
      return
    }

    const numberIndex = isNumberJump(e)
    if (numberIndex != null) {
      if (jumpToTopNumber(numberIndex)) {
        e.preventDefault()
        e.stopPropagation()
      }
      return
    }

    const els = topElements()
    if (!els.length) return
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const current = activeEl ? els.indexOf(activeEl) : -1
    const currentId = activeEl?.getAttribute('data-kg-menu-top') ?? ''
    const currentItem = items.find((item) => item.id === currentId)
    const isFolder = Boolean(currentItem?.children?.length)

    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault()
        focusTopAt(current + 1)
        break
      case 'ArrowLeft':
        e.preventDefault()
        focusTopAt(current - 1)
        break
      case 'ArrowDown':
        if (isFolder) {
          e.preventDefault()
          setOpenId(currentId)
        } else {
          e.preventDefault()
          focusTopAt(current + 1)
        }
        break
      case 'ArrowUp':
        e.preventDefault()
        focusTopAt(current - 1)
        break
      case 'Home':
        e.preventDefault()
        focusTopAt(0)
        break
      case 'End':
        e.preventDefault()
        focusTopAt(els.length - 1)
        break
      default:
        break
    }
  }

  function onMenuContentKeyDown(e: ReactKeyboardEvent<HTMLDivElement>, folderId: string) {
    if (e.defaultPrevented) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setOpenId(null)
      requestAnimationFrame(() => focusTopId(folderId))
      return
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      openNextTopFolder(folderId)
      return
    }
    const numberIndex = isNumberJump(e)
    if (numberIndex != null) {
      if (items[numberIndex] && !isPlaceholderMenu(items[numberIndex])) {
        e.preventDefault()
        e.stopPropagation()
        setOpenId(null)
        const item = items[numberIndex]
        requestAnimationFrame(() => {
          activateTop(item)
        })
      }
    }
  }

  return (
    <nav
      ref={navRef}
      className="kg-menubar w-full"
      aria-label={label ?? 'Menu'}
      onKeyDown={onNavKeyDown}
    >
      <div className="flex min-h-10 w-full items-stretch overflow-x-auto px-[var(--kg-page-padding-x)]">
        {items.map((item) => {
          const isLeaf = !item.children?.length
          if (isLeaf) {
            if (isPlaceholderMenu(item)) {
              return (
                <span
                  key={item.id}
                  className={cn(menubarLinkClass, 'cursor-not-allowed opacity-60')}
                  aria-disabled="true"
                >
                  {menuLabel(item)}
                </span>
              )
            }
            return (
              <a
                key={item.id}
                data-kg-menu-top={item.id}
                className={cn(
                  menubarLinkClass,
                  active === item.id && 'border-[var(--kg-tab-indicator)] font-semibold text-[var(--kg-text)]',
                )}
                href={menuItemHref(app, item)}
                aria-current={active === item.id ? 'page' : undefined}
                onClick={onSpaLinkClick}
              >
                {menuLabel(item)}
              </a>
            )
          }
          return (
            <DropdownMenu
              key={item.id}
              open={openId === item.id}
              onOpenChange={(open) =>
                setOpenId((current) => (open ? item.id : current === item.id ? null : current))
              }
            >
              <DropdownMenuTrigger
                data-kg-menu-top={item.id}
                className={cn(
                  menubarLinkClass,
                  hasActiveDescendant(item, active) &&
                    'border-[var(--kg-tab-indicator)] font-semibold text-[var(--kg-text)]',
                )}
              >
                <span>{menuLabel(item)}</span>
                <span className="-mt-0.5 text-xs opacity-85" aria-hidden="true">
                  ▾
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="max-h-[min(24rem,70vh)]"
                onKeyDown={(e) => onMenuContentKeyDown(e, item.id)}
                onEscapeKeyDown={() => {
                  restoreOnCloseRef.current = true
                }}
                onCloseAutoFocus={(e) => {
                  if (!restoreOnCloseRef.current) return
                  restoreOnCloseRef.current = false
                  if (onRestoreFocus()) e.preventDefault()
                }}
              >
                <MenuNodes
                  nodes={item.children ?? []}
                  app={app}
                  active={active}
                  onSelectItem={() => setOpenId(null)}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          )
        })}
      </div>
    </nav>
  )
}

type SidebarFlatEntry = {
  node: MenuItem
  depth: number
  parentId: string | null
  group: boolean
  expanded: boolean
}

function flattenSidebarEntries(
  nodes: MenuItem[],
  collapsedGroups: Set<string>,
  parentId: string | null = null,
  depth = 0,
  out: SidebarFlatEntry[] = [],
): SidebarFlatEntry[] {
  for (const node of nodes) {
    const group = Boolean(node.children?.length)
    const expanded = group && !collapsedGroups.has(node.id)
    out.push({ node, depth, parentId, group, expanded })
    if (group && expanded) {
      flattenSidebarEntries(node.children ?? [], collapsedGroups, node.id, depth + 1, out)
    }
  }
  return out
}

function firstFocusableChildId(node: MenuItem): string {
  for (const child of node.children ?? []) {
    if (!isPlaceholderMenu(child)) return child.id
  }
  return ''
}

function SidebarNodes({
  nodes,
  depth = 0,
  parentId = null,
  app,
  active,
  collapsedGroups,
  rovingId,
  onToggleGroup,
}: {
  nodes: MenuItem[]
  depth?: number
  parentId?: string | null
  app: string
  active: string
  collapsedGroups: Set<string>
  rovingId: string
  onToggleGroup: (id: string) => void
}) {
  const indentStyle = { paddingInlineStart: `calc(0.625rem + ${depth} * 0.85rem)` }
  return (
    <>
      {nodes.map((node) => {
        const isLeaf = !node.children?.length
        if (isLeaf) {
          if (isPlaceholderMenu(node)) {
            return (
              <span
                key={node.id}
                className="kg-sidebar-item"
                style={indentStyle}
                aria-disabled="true"
                tabIndex={-1}
                data-kg-sidebar-item=""
                data-kg-menu-id={node.id}
                data-kg-menu-parent={parentId ?? undefined}
                data-kg-menu-disabled="true"
                data-kg-menu-top={depth === 0 ? node.id : undefined}
              >
                {menuLabel(node)}
              </span>
            )
          }
          const isActive = active === node.id
          return (
            <a
              key={node.id}
              href={menuItemHref(app, node)}
              className="kg-sidebar-item"
              style={indentStyle}
              aria-current={isActive ? 'page' : undefined}
              tabIndex={node.id === rovingId ? 0 : -1}
              data-kg-sidebar-item=""
              data-kg-menu-id={node.id}
              data-kg-menu-parent={parentId ?? undefined}
              data-kg-menu-depth={depth}
              data-kg-menu-top={depth === 0 ? node.id : undefined}
              onClick={onSpaLinkClick}
            >
              <span className="min-w-0 flex-1 truncate">{menuLabel(node)}</span>
            </a>
          )
        }
        const isCollapsed = collapsedGroups.has(node.id)
        const containsActive = hasActiveDescendant(node, active)
        return (
          <div key={node.id} className="kg-sidebar-group">
            <button
              type="button"
              className="kg-sidebar-item kg-sidebar-group-trigger"
              style={indentStyle}
              aria-expanded={!isCollapsed}
              tabIndex={node.id === rovingId ? 0 : -1}
              data-active={containsActive ? 'true' : undefined}
              data-kg-sidebar-item=""
              data-kg-menu-id={node.id}
              data-kg-menu-parent={parentId ?? undefined}
              data-kg-menu-depth={depth}
              data-kg-menu-group="true"
              data-kg-menu-expanded={!isCollapsed ? 'true' : 'false'}
              data-kg-menu-top={depth === 0 ? node.id : undefined}
              onClick={() => onToggleGroup(node.id)}
            >
              <span className="min-w-0 flex-1 truncate text-start">{menuLabel(node)}</span>
              <ChevronDownIcon
                className={cn('kg-sidebar-caret h-3.5 w-3.5', isCollapsed && '-rotate-90')}
                aria-hidden="true"
              />
            </button>
            {!isCollapsed ? (
              <div className="kg-sidebar-group-items">
                <SidebarNodes
                  nodes={node.children ?? []}
                  depth={depth + 1}
                  parentId={node.id}
                  app={app}
                  active={active}
                  collapsedGroups={collapsedGroups}
                  rovingId={rovingId}
                  onToggleGroup={onToggleGroup}
                />
              </div>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

type SidebarMenuProps = {
  app: string
  items: MenuItem[]
  active: string
  label?: string
  navRef: RefObject<HTMLElement | null>
  collapsedGroups: Set<string>
  onToggleGroup: (id: string) => void
}

function SidebarMenu({
  app,
  items,
  active,
  label,
  navRef,
  collapsedGroups,
  onToggleGroup,
}: SidebarMenuProps) {
  const [rovingId, setRovingId] = useState('')
  const focusable = useMemo(
    () =>
      flattenSidebarEntries(items, collapsedGroups).filter(
        (entry) => !isPlaceholderMenu(entry.node),
      ),
    [items, collapsedGroups],
  )
  const activeEntry = focusable.find((entry) => entry.node.id === active)
  const currentRovingId = focusable.some((entry) => entry.node.id === rovingId)
    ? rovingId
    : (activeEntry?.node.id ?? focusable[0]?.node.id ?? '')

  const focusItem = useCallback(
    (id: string): boolean => {
      const nav = navRef.current
      if (!nav || !id) return false
      const el = nav.querySelector<HTMLElement>(
        `[data-kg-sidebar-item][data-kg-menu-id="${CSS.escape(id)}"]`,
      )
      if (!el || el.getAttribute('aria-disabled') === 'true') return false
      setRovingId(id)
      el.focus()
      return true
    },
    [navRef],
  )

  function onKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    if (!focusable.length) return
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const itemEl = activeEl?.closest<HTMLElement>('[data-kg-sidebar-item]') ?? null
    const currentId = itemEl?.getAttribute('data-kg-menu-id') || currentRovingId
    const foundIndex = focusable.findIndex((entry) => entry.node.id === currentId)
    const index = foundIndex >= 0 ? foundIndex : 0
    const current = focusable[index]

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault()
        focusItem(focusable[(index + 1) % focusable.length].node.id)
        return
      }
      case 'ArrowUp': {
        e.preventDefault()
        focusItem(focusable[(index - 1 + focusable.length) % focusable.length].node.id)
        return
      }
      case 'Home': {
        e.preventDefault()
        focusItem(focusable[0].node.id)
        return
      }
      case 'End': {
        e.preventDefault()
        focusItem(focusable[focusable.length - 1].node.id)
        return
      }
      case 'ArrowRight': {
        if (!current?.group) return
        e.preventDefault()
        if (!current.expanded) {
          onToggleGroup(current.node.id)
          const childId = firstFocusableChildId(current.node)
          if (childId) {
            requestAnimationFrame(() => {
              focusItem(childId)
            })
          }
          return
        }
        const child = focusable
          .slice(index + 1)
          .find((entry) => entry.parentId === current.node.id)
        if (child) focusItem(child.node.id)
        return
      }
      case 'ArrowLeft': {
        e.preventDefault()
        if (current?.group && current.expanded) {
          onToggleGroup(current.node.id)
          return
        }
        if (current?.parentId) focusItem(current.parentId)
        return
      }
      case ' ': {
        if (itemEl?.tagName === 'A') {
          e.preventDefault()
          itemEl.click()
        }
        return
      }
      default:
        return
    }
  }

  return (
    <nav
      ref={navRef}
      className="kg-sidebar-menu"
      aria-label={label ?? 'Menu'}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const itemEl = (e.target as HTMLElement).closest<HTMLElement>('[data-kg-sidebar-item]')
        const id = itemEl?.getAttribute('data-kg-menu-id')
        if (id) setRovingId(id)
      }}
    >
      <SidebarNodes
        nodes={items}
        app={app}
        active={active}
        collapsedGroups={collapsedGroups}
        rovingId={currentRovingId}
        onToggleGroup={onToggleGroup}
      />
    </nav>
  )
}

export function LayoutMenu(props: Props) {
  const registry = getLayoutRegistry()
  const when = props.when ?? true

  const [menuDisplay] = useMenuDisplay()
  const mobile = useIsMobile()
  const sidebarMode = menuDisplay === 'sidebar' || mobile
  const [menuPaneOpen, setMenuPaneOpen] = useMenuPaneOpen()
  const locale = useI18nLocale()
  const [appName, setAppName] = useState('')
  const [items, setItems] = useState<MenuItem[]>([])
  const [active, setActive] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [, setUrlVersion] = useState(0)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set())
  const navRef = useRef<HTMLElement | null>(null)
  const prevFocusRef = useRef<HTMLElement | null>(null)
  const restoreOnCloseRef = useRef(false)
  const loadedAppRef = useRef('')
  const pendingSidebarFocusRef = useRef(false)
  const [focusRequest, setFocusRequest] = useState(0)

  const mountedApp = props.app?.trim() ?? ''
  const activeRoute = currentAppRoute()
  const routeMatchesApp = !mountedApp || !activeRoute || activeRoute === mountedApp
  const routePage = routeMatchesApp ? currentMenuPage() : ''
  const routeModel = routeMatchesApp ? modelFromModelPage(routePage) : ''
  const routeForm = routeMatchesApp ? formScreenFromFormPage(routePage) : ''
  const syntheticModelItem: MenuItem | null = routeModel
    ? {
        id: `__model__:${routeModel}`,
        label: humanizeLabel(routeModel),
        model: routeModel,
        route: routePage,
      }
    : null
  const syntheticFormItem: MenuItem | null = routeForm
    ? {
        id: `__form__:${routeForm}`,
        label: humanizeLabel(routeForm),
        view: routeForm,
        route: routePage,
      }
    : null
  const selected = routeMatchesApp
    ? (syntheticFormItem ??
      syntheticModelItem ??
      (items.length > 0 ? resolveMenuSelection(items, routePage) : null))
    : null
  const ready = !loading && !loadError
  const hasMenus = items.length > 0
  const show = when && (loading || hasMenus || Boolean(loadError))

  const navigableLeaves = useMemo(
    () => flattenMenuItems(items).filter((item) => !isPlaceholderMenu(item)),
    [items],
  )

  const restoreFocus = useCallback((): boolean => {
    const el = prevFocusRef.current
    prevFocusRef.current = null
    if (!el || !document.contains(el)) return false
    el.focus()
    return true
  }, [])

  const toggleSidebarGroup = useCallback((id: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const expandPathToActive = useCallback(() => {
    const ancestors = menuPathTo(items, active).slice(0, -1)
    if (!ancestors.length) return
    setCollapsedGroups((prev) => {
      if (!ancestors.some((id) => prev.has(id))) return prev
      const next = new Set(prev)
      for (const id of ancestors) next.delete(id)
      return next
    })
  }, [items, active])

  useEffect(() => {
    expandPathToActive()
  }, [expandPathToActive])

  useEffect(() => {
    if (sidebarMode) setOpenMenuId(null)
  }, [menuDisplay, mobile, sidebarMode])

  const focusSidebarMenu = useCallback((): boolean => {
    const nav = navRef.current
    if (!nav) return false
    const els = Array.from(
      nav.querySelectorAll<HTMLElement>('[data-kg-sidebar-item]:not([aria-disabled="true"])'),
    )
    if (!els.length) return false
    const activeEl = document.activeElement
    if (
      activeEl instanceof HTMLElement &&
      nav.contains(activeEl) &&
      activeEl.matches('[data-kg-sidebar-item]')
    ) {
      return true
    }
    prevFocusRef.current = activeEl instanceof HTMLElement ? activeEl : null
    const target =
      (active
        ? els.find((el) => el.getAttribute('data-kg-menu-id') === active)
        : undefined) ?? els[0]
    target.focus()
    return true
  }, [active])

  useEffect(() => {
    if (!pendingSidebarFocusRef.current) return
    if (!sidebarMode || !menuPaneOpen) return
    if (focusSidebarMenu()) pendingSidebarFocusRef.current = false
  }, [
    focusRequest,
    sidebarMode,
    mobile,
    menuPaneOpen,
    focusSidebarMenu,
    items,
    collapsedGroups,
  ])

  const focusAppMenu = useCallback(() => {
    if (sidebarMode) {
      const activeEl = document.activeElement
      const nav = navRef.current
      if (
        menuPaneOpen &&
        nav &&
        activeEl instanceof HTMLElement &&
        nav.contains(activeEl) &&
        activeEl.matches('[data-kg-sidebar-item]')
      ) {
        return
      }
      pendingSidebarFocusRef.current = true
      expandPathToActive()
      if (!menuPaneOpen) setMenuPaneOpen(true)
      setFocusRequest((value) => value + 1)
      return
    }
    const nav = navRef.current
    if (!nav) return
    const els = Array.from(nav.querySelectorAll<HTMLElement>('[data-kg-menu-top]'))
    if (!els.length) return
    const activeEl = document.activeElement
    if (activeEl instanceof HTMLElement && nav.contains(activeEl) && activeEl.matches('[data-kg-menu-top]')) {
      return
    }
    prevFocusRef.current = activeEl instanceof HTMLElement ? activeEl : null

    const activeTop = items.find((item) => hasActiveDescendant(item, active))
    const target = activeTop
      ? (nav.querySelector<HTMLElement>(
          `[data-kg-menu-top="${CSS.escape(activeTop.id)}"]`,
        ) ?? els[0])
      : els[0]
    target.focus()
    if (activeTop?.children?.length) {
      setOpenMenuId(activeTop.id)
    } else if (!activeTop) {
      const first = items[0]
      if (first?.children?.length) setOpenMenuId(first.id)
    }
  }, [items, active, sidebarMode, menuPaneOpen, setMenuPaneOpen, expandPathToActive])

  const stepMenuPage = useCallback(
    (delta: 1 | -1) => {
      if (!appName || !navigableLeaves.length) return
      const page = currentMenuPage()
      let index = navigableLeaves.findIndex(
        (item) =>
          item.id === active ||
          menuRouteOf(item) === page ||
          (menuRouteOf(item) && page.startsWith(menuRouteOf(item) + '/')),
      )
      if (index < 0) index = delta > 0 ? -1 : 0
      const next =
        navigableLeaves[(index + delta + navigableLeaves.length) % navigableLeaves.length]
      if (!next) return
      setOpenMenuId(null)
      navigateApp(menuPagePath(appName, menuRouteOf(next)))
    },
    [appName, active, navigableLeaves],
  )

  useKeymapAction('nav_menu_focus', focusAppMenu)
  useKeymapAction('nav_menu_prev', useCallback(() => stepMenuPage(-1), [stepMenuPage]))
  useKeymapAction('nav_menu_next', useCallback(() => stepMenuPage(1), [stepMenuPage]))

  function syncFromUrl(list: MenuItem[], name: string) {
    const currentRoute = currentAppRoute()
    if (name && currentRoute && currentRoute !== name) return
    if (!list.length) {
      setActive('')
      return
    }
    const page = currentMenuPage()
    if (modelFromModelPage(page) || formScreenFromFormPage(page)) {
      setActive('')
      return
    }
    const leaf = resolveMenuSelection(list, page)
    setActive(leaf?.id ?? '')
    if (!name || !leaf) return
    const want = menuRouteOf(leaf)
    if (page !== want && !page.startsWith(want + '/')) {
      navigateApp(menuPagePath(name, want), true, { keepSearch: true })
    }
  }

  useEffect(() => {
    const name = props.app?.trim() || inferAppName()
    if (!name) {
      setLoadError('Could not infer app name for menus')
      setLoading(false)
      return
    }
    let cancelled = false
    ;(async () => {
      // Spec refresh keeps the current menu mounted (no loading flash / closed dropdowns).
      const refreshInPlace = loadedAppRef.current === name
      setAppName(name)
      if (!refreshInPlace) setLoading(true)
      setLoadError('')
      if (!refreshInPlace) {
        setOpenMenuId(null)
        setCollapsedGroups(new Set())
      }
      try {
        const menus = await fetchAppMenus(name)
        if (cancelled) return
        loadedAppRef.current = name
        setItems(menus)
        setUrlVersion((v) => v + 1)
        syncFromUrl(menus, name)
      } catch (e) {
        if (cancelled) return
        setLoadError(e instanceof Error ? e.message : String(e))
        if (!refreshInPlace) setItems([])
        if (!refreshInPlace) setActive('')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [props.app, props.refreshRevision])

  useEffect(() => {
    const onLoc = () => {
      setUrlVersion((v) => v + 1)
      if (!items.length) return
      syncFromUrl(items, appName)
    }
    window.addEventListener('popstate', onLoc)
    window.addEventListener('kaizengo:location', onLoc)
    return () => {
      window.removeEventListener('popstate', onLoc)
      window.removeEventListener('kaizengo:location', onLoc)
    }
  }, [items, appName, registry])

  useEffect(() => () => registry.setNav(null), [registry])

  useEffect(() => {
    registry.setMenuState({
      app: appName,
      ready,
      error: loadError,
      active,
      selected: selected ? { ...selected, label: menuLabel(selected) } : null,
      hasMenus,
    })
  }, [appName, ready, loadError, active, selected?.id, hasMenus, registry, locale])

  useEffect(() => {
    if (!show) {
      registry.setNav(null)
      return
    }
    const nav: ReactNode = loadError ? (
      <p className="kg-menubar-error px-6 py-2 text-sm text-red-600">{loadError}</p>
    ) : !loading && appName && hasMenus ? (
      sidebarMode ? (
        <SidebarMenu
          app={appName}
          items={items}
          active={active}
          label={props.label}
          navRef={navRef}
          collapsedGroups={collapsedGroups}
          onToggleGroup={toggleSidebarGroup}
        />
      ) : (
        <MenuBar
          app={appName}
          items={items}
          active={active}
          label={props.label}
          navRef={navRef}
          openId={openMenuId}
          setOpenId={setOpenMenuId}
          onRestoreFocus={restoreFocus}
          restoreOnCloseRef={restoreOnCloseRef}
        />
      )
    ) : null
    registry.setNav(nav)
  }, [
    show,
    loadError,
    loading,
    appName,
    hasMenus,
    items,
    active,
    props.label,
    registry,
    sidebarMode,
    mobile,
    openMenuId,
    collapsedGroups,
    restoreFocus,
    toggleSidebarGroup,
  ])

  return null
}
