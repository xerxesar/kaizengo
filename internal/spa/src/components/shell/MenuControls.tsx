import { ArrowLeftToLine, Check, PanelLeft, PanelTop, Pin, PinOff, Settings } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { t } from '@/lib/i18n-context'
import { useI18nLocale } from '@/lib/i18n-runtime'
import { useMenuPaneState, setMenuPaneAutoHide, setMenuPaneEdgeReveal } from '@/lib/menu-pane'
import { updateMenuDisplayPreference } from '@/lib/preferences'

/** Bottom control row shown inside the sidebar app menu. */
export function SidebarMenuControls() {
  useI18nLocale()
  const pane = useMenuPaneState()
  return (
    <div
      className="kg-sidebar-controls"
      role="toolbar"
      aria-label={t('shell.menu.controls')}
    >
      <button
        type="button"
        className="kg-pane-tool"
        title={t('shell.menu.toggle_top')}
        aria-label={t('shell.menu.toggle_top')}
        onClick={() => void updateMenuDisplayPreference('top')}
      >
        <PanelTop size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="kg-pane-tool"
        title={t('shell.menu.autohide')}
        aria-label={t('shell.menu.autohide')}
        aria-pressed={pane.autoHide}
        onClick={() => setMenuPaneAutoHide(!pane.autoHide)}
      >
        {pane.autoHide ? (
          <PinOff size={16} aria-hidden="true" />
        ) : (
          <Pin size={16} aria-hidden="true" />
        )}
      </button>
      <button
        type="button"
        className="kg-pane-tool"
        title={t('shell.menu.edge_reveal')}
        aria-label={t('shell.menu.edge_reveal')}
        aria-pressed={pane.edgeReveal}
        onClick={() => setMenuPaneEdgeReveal(!pane.edgeReveal)}
      >
        <ArrowLeftToLine size={16} aria-hidden="true" />
      </button>
    </div>
  )
}

/** Gear dropdown with the same menu controls when the app menu lives in the navbar. */
export function NavbarMenuControls() {
  useI18nLocale()
  const pane = useMenuPaneState()
  return (
    <div className="kg-menubar-controls">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="kg-pane-tool"
            title={t('shell.menu.controls')}
            aria-label={t('shell.menu.controls')}
          >
            <Settings size={16} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuLabel>{t('shell.menu.controls')}</DropdownMenuLabel>
          <DropdownMenuItem className="gap-2" onSelect={() => void updateMenuDisplayPreference('sidebar')}>
            <PanelLeft size={16} aria-hidden="true" />
            {t('shell.menu.toggle_sidebar')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2"
            onSelect={(event) => {
              event.preventDefault()
              setMenuPaneAutoHide(!pane.autoHide)
            }}
          >
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
              {pane.autoHide ? <Check size={14} aria-hidden="true" /> : null}
            </span>
            {t('shell.menu.autohide')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="gap-2"
            onSelect={(event) => {
              event.preventDefault()
              setMenuPaneEdgeReveal(!pane.edgeReveal)
            }}
          >
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
              {pane.edgeReveal ? <Check size={14} aria-hidden="true" /> : null}
            </span>
            {t('shell.menu.edge_reveal')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
