import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Progress } from '@/components/ui/progress'
import { ToastHost } from '@/components/ui/toast'
import {
  LayoutContext,
  MenuContext,
  type LayoutRegistry,
  type LayoutSlot,
  type MenuState,
} from '@/lib/layout-context'
import { t } from '@/lib/i18n-context'
import { useMenuDisplay } from '@/lib/menu-display'
import {
  MENU_PANE_WIDTH_MIN,
  setMenuPaneOpen,
  setMenuPaneWidth,
  useMenuPaneState,
} from '@/lib/menu-pane'
import type { ContainerAlign, ContainerSize } from '@/lib/types'

type Props = {
  title?: string
  subtitle?: string
  loading?: boolean
  variant?: 'app' | 'centered'
  containerSize?: ContainerSize
  align?: ContainerAlign
  fullWidth?: boolean
  children?: ReactNode
}

function Container({
  children,
  size = 'fluid',
  align = 'start',
  className = '',
}: {
  children?: ReactNode
  size?: ContainerSize
  align?: ContainerAlign
  className?: string
}) {
  const sizeClass =
    size === 'sm'
      ? 'max-w-[var(--kg-container-sm)]'
      : size === 'md'
        ? 'max-w-[var(--kg-container-md)]'
        : size === 'lg'
          ? 'max-w-[var(--kg-container-lg)]'
          : size === 'xl'
            ? 'max-w-[var(--kg-container-xl)]'
            : 'max-w-none'
  const alignClass = align === 'center' ? 'mx-auto' : 'me-auto'
  return (
    <div className={`w-full px-[var(--kg-page-padding-x)] ${sizeClass} ${alignClass} ${className}`.trim()}>
      {children}
    </div>
  )
}

function clampMenuPaneWidth(px: number): number {
  const max =
    typeof window !== 'undefined'
      ? Math.max(MENU_PANE_WIDTH_MIN, Math.floor(window.innerWidth * 0.6))
      : 900
  return Math.max(MENU_PANE_WIDTH_MIN, Math.min(max, Math.round(px)))
}

function AppMenuPane({
  widthPx,
  label,
  onWidthChange,
  children,
}: {
  widthPx: number
  label: string
  onWidthChange: (widthPx: number) => void
  children: ReactNode
}) {
  const [width, setWidth] = useState(widthPx)
  const widthRef = useRef(width)
  widthRef.current = width
  const [resizing, setResizing] = useState(false)
  const reduceMotion = useReducedMotion()
  const transition =
    reduceMotion || resizing
      ? { duration: 0 }
      : { type: 'spring' as const, stiffness: 420, damping: 42, mass: 0.8 }
  const dragRef = useRef<{
    startX: number
    startW: number
    rtl: boolean
  } | null>(null)

  useEffect(() => {
    setWidth(widthPx)
  }, [widthPx])

  function applyWidth(next: number) {
    widthRef.current = next
    setWidth(next)
  }

  function onResizePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    setResizing(true)
    dragRef.current = {
      startX: e.clientX,
      startW: widthRef.current,
      rtl: document.documentElement.dir === 'rtl',
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  function onResizePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current
    if (!drag) return
    const delta = drag.rtl ? drag.startX - e.clientX : e.clientX - drag.startX
    applyWidth(clampMenuPaneWidth(drag.startW + delta))
  }

  function onResizePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    dragRef.current = null
    setResizing(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    onWidthChange(widthRef.current)
  }

  return (
    <motion.aside
      id="kg-app-menu-pane"
      className={`kg-layout-pane${resizing ? ' kg-layout-pane-resizing' : ''}`}
      data-pane-position="left"
      aria-label={label}
      initial={{ width: 0, opacity: 0, borderRightWidth: 0 }}
      animate={{ width, opacity: 1, borderRightWidth: 2 }}
      exit={{ width: 0, opacity: 0, borderRightWidth: 0 }}
      transition={transition}
    >
      <div
        className="kg-pane-resize kg-pane-resize-left"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('shell.menu.resize')}
        onPointerDown={onResizePointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
      />
      <div
        className="kg-layout-pane-body"
        style={{ width: `calc(min(${width}px, 60vw) - 2px)` }}
      >
        {children}
      </div>
    </motion.aside>
  )
}

function menuStateEqual(a: MenuState, b: MenuState): boolean {
  return (
    a.app === b.app &&
    a.ready === b.ready &&
    a.error === b.error &&
    a.active === b.active &&
    a.selected?.id === b.selected?.id &&
    a.hasMenus === b.hasMenus
  )
}

export function Layout(props: Props) {
  const [slotActions, setSlotActions] = useState<LayoutSlot | null>(null)
  const [slotAlerts, setSlotAlerts] = useState<LayoutSlot | null>(null)
  const [slotNav, setSlotNav] = useState<LayoutSlot | null>(null)
  const [menu, setMenu] = useState<MenuState>({
    app: '',
    ready: false,
    error: '',
    active: '',
    selected: null,
    hasMenus: false,
  })

  const registry = useMemo<LayoutRegistry>(
    () => ({
      setActions: setSlotActions,
      setAlerts: setSlotAlerts,
      setNav: setSlotNav,
      setTabs: setSlotNav,
      setMain: () => {},
      setMenuState: (state) => setMenu((prev) => (menuStateEqual(prev, state) ? prev : state)),
    }),
    [],
  )

  const pageAlign = props.variant === 'centered' ? 'center' : (props.align ?? 'start')
  const [menuDisplay] = useMenuDisplay()
  const menuPane = useMenuPaneState()
  const menuPaneOpen = menuPane.open
  const sidebarMode = menuDisplay === 'sidebar' && slotNav != null
  const paneLabel = props.title || t('shell.menu.title')
  const paneToggleLabel = menuPaneOpen ? t('shell.menu.hide_pane') : t('shell.menu.show_pane')

  const titleBar = props.title ? (
    <div className="w-full border-b border-[var(--kg-border)] bg-[var(--kg-header-bg)]">
      <Container size={props.containerSize ?? 'fluid'} align={pageAlign}>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {sidebarMode ? (
              <button
                type="button"
                className="kg-pane-toggle"
                title={paneToggleLabel}
                aria-label={paneToggleLabel}
                aria-expanded={menuPaneOpen}
                aria-controls="kg-app-menu-pane"
                onClick={() => setMenuPaneOpen(!menuPaneOpen)}
              >
                {menuPaneOpen ? (
                  <PanelLeftClose size={18} aria-hidden="true" />
                ) : (
                  <PanelLeftOpen size={18} aria-hidden="true" />
                )}
              </button>
            ) : null}
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--kg-text)]">
                {menu.selected?.label || props.title}
              </h1>
              {menu.selected?.label && menu.selected.label !== props.title ? (
                <p className="mt-0.5 text-sm text-[var(--kg-text-secondary)]">{props.title}</p>
              ) : props.subtitle ? (
                <p className="mt-1 text-sm text-[var(--kg-text-secondary)]">{props.subtitle}</p>
              ) : null}
            </div>
          </div>
          {slotActions}
        </div>
      </Container>
    </div>
  ) : null

  const body = props.fullWidth ? (
    <main className="kg-layout-main flex min-h-0 w-full min-w-0 flex-[1_0_auto] flex-col overflow-visible">
      <MainBody loading={props.loading}>{props.children}</MainBody>
    </main>
  ) : (
    <Container
      size={props.containerSize ?? 'fluid'}
      align={pageAlign}
      className="flex min-h-0 flex-[1_0_auto] flex-col"
    >
      <div className="kg-layout-page flex min-h-0 w-full min-w-0 flex-[1_0_auto] flex-col gap-[var(--kg-layout-gap)] py-[var(--kg-page-padding-y)]">
        {slotAlerts ? <div className="kg-layout-alerts w-full shrink-0">{slotAlerts}</div> : null}
        <main className="kg-layout-main flex min-h-0 w-full min-w-0 flex-[1_0_auto] flex-col overflow-visible">
          <MainBody loading={props.loading}>{props.children}</MainBody>
        </main>
      </div>
    </Container>
  )

  return (
    <LayoutContext.Provider value={registry}>
      <MenuContext.Provider value={menu}>
        <div
          className={`kg-layout flex min-h-0 w-full flex-[1_0_auto] bg-[var(--kg-bg)] ${
            sidebarMode ? 'kg-layout-pane-mode flex-row' : 'flex-col'
          } ${props.variant === 'centered' ? 'min-h-[calc(100vh-3rem)] justify-center' : ''}`}
        >
          {sidebarMode ? (
            <AnimatePresence initial={false}>
              {menuPaneOpen ? (
                <AppMenuPane
                  key="app-menu-pane"
                  widthPx={menuPane.widthPx}
                  label={paneLabel}
                  onWidthChange={setMenuPaneWidth}
                >
                  {slotNav}
                </AppMenuPane>
              ) : null}
            </AnimatePresence>
          ) : slotNav ? (
            <div className="kg-layout-menubar w-full shrink-0">{slotNav}</div>
          ) : null}
          <div
            className={
              sidebarMode
                ? 'kg-layout-content flex min-h-0 min-w-0 flex-1 flex-col'
                : 'contents'
            }
          >
            {titleBar}
            {body}
          </div>
        </div>
        <ToastHost />
      </MenuContext.Provider>
    </LayoutContext.Provider>
  )
}

function MainBody({ children, loading }: { children?: ReactNode; loading?: boolean }) {
  if (loading) {
    return (
      <div className="kg-layout-body flex w-full min-w-0 flex-col gap-[var(--kg-layout-gap)]">
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      </div>
    )
  }
  return (
    <div className="kg-layout-body flex min-h-0 w-full min-w-0 flex-[1_0_auto] flex-col gap-[var(--kg-layout-gap)]">
      {children}
    </div>
  )
}
