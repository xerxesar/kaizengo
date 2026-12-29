import { useMemo, useState, type ReactNode } from 'react'
import { Progress } from '@/components/ui/progress'
import { ToastHost } from '@/components/ui/toast'
import {
  LayoutContext,
  MenuContext,
  type LayoutRegistry,
  type LayoutSlot,
  type MenuState,
} from '@/lib/layout-context'
import { useMenuDisplay } from '@/lib/menu-display'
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
  const sidebarMode = menuDisplay === 'sidebar' && slotNav != null

  const titleBar = props.title ? (
    <div className="w-full border-b border-[var(--kg-border)] bg-[var(--kg-header-bg)]">
      <Container size={props.containerSize ?? 'fluid'} align={pageAlign}>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--kg-text)]">
              {menu.selected?.label || props.title}
            </h1>
            {menu.selected?.label && menu.selected.label !== props.title ? (
              <p className="mt-0.5 text-sm text-[var(--kg-text-secondary)]">{props.title}</p>
            ) : props.subtitle ? (
              <p className="mt-1 text-sm text-[var(--kg-text-secondary)]">{props.subtitle}</p>
            ) : null}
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
        {sidebarMode ? (
          <div
            className={`kg-layout kg-layout-sidebar-mode flex min-h-0 w-full flex-[1_0_auto] flex-row bg-[var(--kg-bg)] ${
              props.variant === 'centered' ? 'min-h-[calc(100vh-3rem)] justify-center' : ''
            }`}
          >
            <aside className="kg-layout-sidebar">{slotNav}</aside>
            <div className="kg-layout-content flex min-h-0 min-w-0 flex-1 flex-col">
              {titleBar}
              {body}
            </div>
          </div>
        ) : (
          <div
            className={`kg-layout flex min-h-0 w-full flex-[1_0_auto] flex-col bg-[var(--kg-bg)] ${
              props.variant === 'centered' ? 'min-h-[calc(100vh-3rem)] justify-center' : ''
            }`}
          >
            {slotNav ? <div className="kg-layout-menubar w-full shrink-0">{slotNav}</div> : null}
            {titleBar}
            {body}
          </div>
        )}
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
