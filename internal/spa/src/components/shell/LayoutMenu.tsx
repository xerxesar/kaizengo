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
import { getLayoutRegistry, inferAppName } from '@/lib/layout-context'
import { fetchAppMenus } from '@/lib/menu-client'
import { useMenuDisplay } from '@/lib/menu-display'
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
                {node.label}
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
                {node.label}
              </a>
            </DropdownMenuItem>
          )
        }
        return (
          <div key={node.id} className="py-1">
            <DropdownMenuLabel style={{ paddingLeft: `calc(1rem + ${depth} * 1rem)` }}>
              {node.label}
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
                  {item.label}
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
                {item.label}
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
                <span>{item.label}</span>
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

function SidebarNodes({
  nodes,
  depth = 0,
  app,
  active,
  collapsedGroups,
  onToggleGroup,
}: {
  nodes: MenuItem[]
  depth?: number
  app: string
  active: string
  collapsedGroups: Set<string>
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
                data-kg-menu-top={depth === 0 ? node.id : undefined}
              >
                {node.label}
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
              data-kg-menu-top={depth === 0 ? node.id : undefined}
              onClick={onSpaLinkClick}
            >
              <span className="min-w-0 flex-1 truncate">{node.label}</span>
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
              data-active={containsActive ? 'true' : undefined}
              data-kg-menu-top={depth === 0 ? node.id : undefined}
              onClick={() => onToggleGroup(node.id)}
            >
              <span className="min-w-0 flex-1 truncate text-start">{node.label}</span>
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
                  app={app}
                  active={active}
                  collapsedGroups={collapsedGroups}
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
  return (
    <nav ref={navRef} className="kg-sidebar-menu" aria-label={label ?? 'Menu'}>
      <SidebarNodes
        nodes={items}
        app={app}
        active={active}
        collapsedGroups={collapsedGroups}
        onToggleGroup={onToggleGroup}
      />
    </nav>
  )
}

export function LayoutMenu(props: Props) {
  const registry = getLayoutRegistry()
  const when = props.when ?? true

  const [menuDisplay] = useMenuDisplay()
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
    if (menuDisplay !== 'top') setOpenMenuId(null)
  }, [menuDisplay])

  const focusAppMenu = useCallback(() => {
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
      if (menuDisplay === 'sidebar') expandPathToActive()
    } else if (!activeTop) {
      const first = items[0]
      if (first?.children?.length) setOpenMenuId(first.id)
    }
  }, [items, active, menuDisplay, expandPathToActive])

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
      registry.setNav(null)
    }
  }, [items, appName, registry])

  useEffect(() => {
    registry.setMenuState({
      app: appName,
      ready,
      error: loadError,
      active,
      selected,
      hasMenus,
    })
  }, [appName, ready, loadError, active, selected?.id, hasMenus, registry])

  useEffect(() => {
    if (!show) {
      registry.setNav(null)
      return
    }
    const nav: ReactNode = loadError ? (
      <p className="kg-menubar-error px-6 py-2 text-sm text-red-600">{loadError}</p>
    ) : !loading && appName && hasMenus ? (
      menuDisplay === 'sidebar' ? (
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
    menuDisplay,
    openMenuId,
    collapsedGroups,
    restoreFocus,
    toggleSidebarGroup,
  ])

  return null
}
