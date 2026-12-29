import { startTransition, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import { ChevronDownIcon, Eye, EyeOff, LayoutGrid, LayoutGridIcon, LogOut, Search, SquareTerminal, UserRound } from 'lucide-react'
import { motion } from 'motion/react'
import { Alert } from '@/components/ui/alert'
import { AppIconBadge } from '@/components/ui/app-icon'
import { Button } from '@/components/ui/button'
import { SparklesIcon } from '@/components/ui/sparkles-icon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AiChatDock } from '@/components/shell/AiChatDock'
import { ConfirmHost } from '@/components/shell/ConfirmHost'
import { CommandPalette } from '@/components/shell/CommandPalette'
import { Inbox } from '@/components/shell/Inbox'
import { Layout } from '@/components/shell/Layout'
import { LayoutMain } from '@/components/shell/LayoutMain'
import { LayoutMenu } from '@/components/shell/LayoutMenu'
import { Terminal } from '@/components/shell/Terminal'
import { ViewHost } from '@/components/shell/ViewHost'
import { PublicViewHost } from '@/components/shell/PublicViewHost'
import { AuthProvider } from '@/lib/auth-context'
import { PlacementProvider, usePlacement } from '@/lib/placement'
import { PlacementSwitcher } from '@/components/shell/PlacementSwitcher'
import { WelcomePlacement } from '@/components/shell/WelcomePlacement'
import { fetchMe, logout, type AuthUser } from '@/lib/auth'
import {
  activateStoredDB,
  getStoredDB,
  getStoredDebug,
  syncPrefsFromURL,
  syncURLFromPrefs,
} from '@/lib/db-prefs'
import {
  DEFAULT_APPS_MENU_SETTINGS,
  applyUserPreferences,
  cn,
  fetchAppsMenuSettings,
  fetchNavApps,
  fetchUserPreferences,
  invalidateModelViews,
  setI18nLocale,
  syncDocumentLocale,
  t,
  useI18nLocale,
  type AppsMenuSettings,
} from '@/lib'
import { KeymapProvider } from '@/lib/keymap'
import {
  AI_PANEL_STATE_EVENT,
  loadAiPanelState,
  setAiPanelOpen,
  setAiPanelPosition,
  toggleAiPanel,
} from '@/lib/ai-panel'
import { openTerminal } from '@/lib/platform-shell'
import { getTheme, themeIconHref, type ThemeId } from '@/lib/theme'
import type { NavEntry } from '@/lib/nav'
import { homeAppPath, homeShellPath, isPlainLeftClick, appPath, navigateApp } from '@/lib/menu-route'
import { AccountPage } from '@/pages/Account'
import { Login } from '@/pages/Login'

function DebugBar() {
  const [enabled, setEnabled] = useState(getStoredDebug())
  const [clientDB, setClientDB] = useState(getStoredDB())
  const [activeDB, setActiveDB] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [showBar, setShowBar] = useState(false)

  function pushLog(msg: string) {
    const line = `[${new Date().toISOString().slice(11, 19)}] ${msg}`
    setLogs((prev) => [line, ...prev].slice(0, 80))
    console.log('[kaizengo:debug]', msg)
  }

  async function refreshActive() {
    try {
      const res = await fetch('/web/database/status', { credentials: 'include' })
      if (!res.ok) {
        pushLog(`status failed (${res.status})`)
        return
      }
      const data = await res.json()
      const active = String(data.active ?? '')
      setActiveDB(active)
      pushLog(`active=${active || '(none)'} client=${getStoredDB() || '(none)'}`)
    } catch (e) {
      pushLog(e instanceof Error ? e.message : String(e))
    }
  }

  function sync() {
    syncPrefsFromURL()
    syncURLFromPrefs()
    setEnabled(getStoredDebug())
    setClientDB(getStoredDB())
    if (getStoredDebug()) {
      pushLog(`prefs db=${getStoredDB() || '(none)'} debug=1`)
      void refreshActive()
    }
  }

  useEffect(() => {
    sync()
    const onPop = () => sync()
    window.addEventListener('popstate', onPop)
    window.addEventListener('kaizengo:db', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('kaizengo:db', onPop)
    }
  }, [])

  if (!enabled) return null

  return (
    <>
      {showBar ? (
        <div className="debug-bar" aria-live="polite">
          <div className="debug-tags">
            <span className="debug-tag active" title="Active platform database">
              active: {activeDB || '(none)'}
            </span>
            <span className="debug-tag client" title="Client selection (localStorage)">
              client: {clientDB || '(none)'}
            </span>
          </div>
          <div className="debug-log">
            {logs.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
        </div>
      ) : null}
      <Button
        variant="secondary"
        className="absolute bottom-0 right-0 z-[20000]"
        onClick={() => setShowBar(!showBar)}
      >
        Debug Bar {showBar ? <EyeOff size={16} /> : <Eye size={16} />}
      </Button>
    </>
  )
}

type AppMenuGroup = { key: string; label: string; apps: NavEntry[] }

const APPS_MENU_WIDTH: Record<number, string> = {
  1: 'w-[min(26rem,calc(100vw-2rem))]',
  2: 'w-[min(42rem,calc(100vw-2rem))]',
  3: 'w-[min(60rem,calc(100vw-2rem))]',
  4: 'w-[min(76rem,calc(100vw-2rem))]',
}

const APPS_MENU_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
}

function groupAppsByCategory(
  apps: NavEntry[],
  otherLabel: string,
  categoryOrder: string[],
): AppMenuGroup[] {
  const groups = new Map<string, AppMenuGroup>()
  for (const app of apps) {
    const categories = (app.categories ?? []).map((value) => value.trim()).filter(Boolean)
    const labels = categories.length ? categories : [otherLabel]
    for (const label of labels) {
      const key = label.toLocaleLowerCase()
      let group = groups.get(key)
      if (!group) {
        group = { key, label, apps: [] }
        groups.set(key, group)
      }
      if (!group.apps.some((entry) => entry.id === app.id)) group.apps.push(app)
    }
  }
  const rank = new Map<string, number>()
  for (const raw of categoryOrder) {
    const key = raw.trim().toLocaleLowerCase()
    if (key && !rank.has(key)) rank.set(key, rank.size)
  }
  const otherKey = otherLabel.toLocaleLowerCase()
  return Array.from(groups.values()).sort((a, b) => {
    const aOther = a.key === otherKey
    const bOther = b.key === otherKey
    if (aOther !== bOther) return aOther ? 1 : -1
    const ra = rank.get(a.key)
    const rb = rank.get(b.key)
    if (ra !== undefined && rb !== undefined) return ra - rb
    if (ra !== undefined) return -1
    if (rb !== undefined) return 1
    return a.label.localeCompare(b.label)
  })
}

const AI_RETURN_KEY = 'kaizengo:ai.return'

function readAiReturnPath(): string {
  try {
    const raw = sessionStorage.getItem(AI_RETURN_KEY)
    if (raw && raw.startsWith('/') && raw !== '/ai' && !raw.startsWith('/ai?') && !raw.startsWith('/ai/')) {
      return raw
    }
  } catch {
    /* ignore private mode storage failures */
  }
  return homeShellPath()
}

function Shell() {
  const params = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const appRoute = params.app ?? ''
  const isAiPage = location.pathname.replace(/\/+$/, '') === '/ai'
  const isAccountPage = location.pathname.replace(/\/+$/, '') === '/account'
  const [lastPagePath, setLastPagePath] = useState(readAiReturnPath)
  const [aiPanel, setAiPanel] = useState(() => loadAiPanelState())
  const aiPanelOpen = aiPanel.open

  const [apps, setApps] = useState<NavEntry[]>([])
  const [appsMenu, setAppsMenu] = useState<AppsMenuSettings>(DEFAULT_APPS_MENU_SETTINGS)
  const [error, setError] = useState('')
  const [shellTitle, setShellTitle] = useState('KaizenGo')
  const [theme, setThemeState] = useState<ThemeId>(getTheme())
  const [user, setUser] = useState<AuthUser | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [appsMenuOpen, setAppsMenuOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [dbReady, setDbReady] = useState(false)
  const [i18nReady, setI18nReady] = useState(false)
  const [viewRevision, setViewRevision] = useState(0)
  useI18nLocale()

  const brandIcon = themeIconHref(theme)
  const localizedApps = apps.map((app) => ({
    ...app,
    title: app.titleKey ? t(app.titleKey) : app.title,
  }))
  const activeEntry = localizedApps.find((a) => a.route === appRoute)
  const hiddenApps = new Set(appsMenu.hiddenApps.map((id) => id.toLocaleLowerCase()))
  const visibleApps = localizedApps.filter((app) => !hiddenApps.has(app.id.toLocaleLowerCase()))
  const appGroups = groupAppsByCategory(
    visibleApps,
    t('shell.apps.other'),
    appsMenu.categoryOrder,
  )
  const appMenuColumns = Math.min(4, Math.max(1, appsMenu.columns || 3))
  const appMenuSections = appsMenu.layout === 'sections'

  const loadApps = useCallback(async () => {
    const [catalog, menu] = await Promise.all([
      fetchNavApps(),
      fetchAppsMenuSettings().catch(() => DEFAULT_APPS_MENU_SETTINGS),
    ])
    setApps(catalog)
    setAppsMenu(menu)
  }, [])

  const syncPreferences = useCallback(async () => {
    try {
      const prefs = await fetchUserPreferences()
      applyUserPreferences(prefs)
    } catch {
      const { locale, dir } = await syncDocumentLocale()
      setI18nLocale(locale, dir)
    }
  }, [])

  const checkAuth = useCallback(async () => {
    setAuthLoading(true)
    try {
      const me = await fetchMe()
      setUser(me)
      if (me) {
        await syncPreferences()
        await loadApps()
      }
    } catch (e) {
      setUser(null)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setAuthLoading(false)
    }
  }, [loadApps, syncPreferences])

  async function handleLogout() {
    await logout()
    setUser(null)
    setApps([])
    navigate(homeShellPath())
  }

  useEffect(() => {
    const onAiPanel = () => {
      setAiPanel(loadAiPanelState())
    }
    window.addEventListener(AI_PANEL_STATE_EVENT, onAiPanel)
    return () => window.removeEventListener(AI_PANEL_STATE_EVENT, onAiPanel)
  }, [])

  useEffect(() => {
    if (isAiPage) return
    const next = location.pathname + location.search
    if (!next || next === '/ai' || next.startsWith('/ai?') || next.startsWith('/ai/')) return
    setLastPagePath(next)
    try {
      sessionStorage.setItem(AI_RETURN_KEY, next)
    } catch {
      /* ignore private mode storage failures */
    }
  }, [isAiPage, location.pathname, location.search])

  useEffect(() => {
    const onSettings = (e: Event) => {
      const detail = (e as CustomEvent<{ shellTitle?: string }>).detail
      if (detail?.shellTitle) setShellTitle(String(detail.shellTitle))
      void syncPreferences()
      void loadApps()
    }
    const onTheme = (e: Event) => {
      const id = (e as CustomEvent<{ theme?: ThemeId }>).detail?.theme
      setThemeState(id ?? getTheme())
    }
    const onApps = () => void loadApps()
    const onToggleApps = () => setAppsMenuOpen(true)
    const onSignOut = () => void handleLogout()
    const onAppUpdated = () => {
      invalidateModelViews()
      setError('')
      startTransition(() => setViewRevision((value) => value + 1))
      void loadApps().catch(() => {})
    }

    window.addEventListener('kaizengo:settings', onSettings)
    window.addEventListener('kaizengo:theme', onTheme)
    window.addEventListener('kaizengo:apps', onApps)
    window.addEventListener('kaizengo:apps-menu', onApps)
    window.addEventListener('kaizengo:shell.toggleApps', onToggleApps)
    window.addEventListener('kaizengo:shell.signOut', onSignOut)
    window.addEventListener('kaizengo:app-updated', onAppUpdated)

    void (async () => {
      syncPrefsFromURL()
      syncURLFromPrefs()
      try {
        if (getStoredDB()) {
          await activateStoredDB()
          window.dispatchEvent(new Event('kaizengo:db'))
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setDbReady(true)
      }
      try {
        const { locale, dir } = await syncDocumentLocale()
        setI18nLocale(locale, dir)
      } finally {
        setI18nReady(true)
      }
      await checkAuth()
    })()

    return () => {
      window.removeEventListener('kaizengo:settings', onSettings)
      window.removeEventListener('kaizengo:theme', onTheme)
      window.removeEventListener('kaizengo:apps', onApps)
      window.removeEventListener('kaizengo:apps-menu', onApps)
      window.removeEventListener('kaizengo:shell.toggleApps', onToggleApps)
      window.removeEventListener('kaizengo:shell.signOut', onSignOut)
      window.removeEventListener('kaizengo:app-updated', onAppUpdated)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkAuth, loadApps])

  if (!i18nReady || !dbReady || authLoading) {
    return (
      <main className="auth-loading">
        <p>{t('shell.loading')}</p>
      </main>
    )
  }

  if (!user) {
    return <Login onlogin={() => void checkAuth()} />
  }

  return (
    <AuthProvider user={user}>
      <PlacementProvider>
        <PlacementGate>
      <KeymapProvider>
        <div className="kg-page kg-app kg-shell-root flex w-full flex-col bg-[var(--kg-bg)]">
          <header className="shell-bar">
            <a
              className="brand"
              href={homeAppPath()}
              data-keymap-id="go-home"
              onClick={(e) => {
                if (!isPlainLeftClick(e)) return
                e.preventDefault()
                navigate(homeShellPath())
              }}
            >
              <img src={brandIcon} alt="KaizenGo" className="brand-icon" />
              <span className="brand-text">{shellTitle}</span>
            </a>

            <DropdownMenu open={appsMenuOpen} onOpenChange={setAppsMenuOpen}>
              <DropdownMenuTrigger
                className="inline-flex h-full items-center gap-2 border-0 bg-transparent px-3 text-sm text-[var(--kg-shell-text)] hover:bg-[var(--kg-shell-hover)]"
                data-keymap-id="toggle-apps"
              >
                <LayoutGridIcon className="h-4 w-4" />
                <span className='pt-0.5 flex flex-row justify-center items-center'>
                  {t('shell.apps')}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className={cn(APPS_MENU_WIDTH[appMenuColumns] ?? APPS_MENU_WIDTH[3], 'p-3')}
              >
                {visibleApps.length ? (
                  <div
                    className={cn(
                      'max-h-[min(72vh,40rem)] overflow-y-auto pe-1',
                      appMenuSections
                        ? 'flex flex-col gap-4'
                        : cn('grid gap-x-5 gap-y-4', APPS_MENU_COLUMNS[appMenuColumns]),
                    )}
                  >
                    {appGroups.map((group) => (
                      <section key={group.key} className="min-w-0">
                        <DropdownMenuLabel className="mb-0.5 border-b border-[var(--kg-border-subtle)] px-2 pb-1.5 pt-0">
                          {group.label}
                        </DropdownMenuLabel>
                        <div
                          className={
                            appMenuSections
                              ? cn('grid gap-0.5', APPS_MENU_COLUMNS[appMenuColumns])
                              : 'flex flex-col gap-0.5'
                          }
                        >
                          {group.apps.map((a) => (
                            <DropdownMenuItem
                              key={`${group.key}:${a.id}`}
                              asChild
                              className={cn(
                                'p-0',
                                activeEntry?.id === a.id && 'bg-[var(--kg-surface-hover)]',
                              )}
                              onKeyDown={(e) => {
                                if (e.key === ' ') {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  navigate(`/${a.route}`)
                                }
                              }}
                            >
                              <a
                                href={appPath(a.route)}
                                className="flex w-full items-start gap-2.5 rounded-[var(--kg-radius)] px-2 py-1.5 text-[var(--kg-text)] no-underline"
                                onClick={(e) => {
                                  if (!isPlainLeftClick(e)) return
                                  e.preventDefault()
                                  navigate(`/${a.route}`)
                                  setAppsMenuOpen(false)
                                }}
                              >
                                <AppIconBadge icon={a.icon} color={a.color} size={30} />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium leading-5">
                                    {a.title}
                                  </span>
                                  {a.summary ? (
                                    <span className="mt-0.5 line-clamp-2 block text-xs leading-4 text-[var(--kg-text-muted)]">
                                      {a.summary}
                                    </span>
                                  ) : null}
                                </span>
                              </a>
                            </DropdownMenuItem>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <div className="px-4 py-3 text-sm text-[var(--kg-text-muted)]">{t('shell.no_apps')}</div>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            <PlacementSwitcher />

            <div className="user-menu">
              <Inbox />
              <button
                type="button"
                className="shell-tool"
                data-keymap-id="command-palette"
                title={t('shell.palette.open')}
                aria-label={t('shell.palette.open')}
                onClick={() => setPaletteOpen(true)}
              >
                <Search size={16} />
              </button>
              <button
                type="button"
                className="shell-tool"
                data-keymap-id="toggle-terminal"
                title={t('shell.terminal.toggle')}
                aria-label={t('shell.terminal.toggle')}
                onClick={() => openTerminal({ toggle: true })}
              >
                <SquareTerminal size={16} />
              </button>

              <button
                type="button"
                className={`shell-tool`}
                data-keymap-id="open-ai"
                aria-current={isAiPage ? 'page' : undefined}
                aria-pressed={isAiPage ? undefined : aiPanelOpen}
                title={t('shell.ai.open')}
                aria-label={t('shell.ai.open')}
                onClick={() => {
                  if (isAiPage) navigate(lastPagePath)
                  else toggleAiPanel()
                }}
              >
                    <SparklesIcon size={16} shimmer={!isAiPage && !aiPanelOpen} className={`h-full w-full shell-tool-ai${isAiPage || aiPanelOpen ? ' shell-tool-active' : ''}`} />
              </button>
              <button
                type="button"
                className="sr-only"
                tabIndex={-1}
                data-keymap-id="toggle-terminal-fullscreen"
                aria-label={t('shell.terminal.fullscreen')}
                onClick={() => openTerminal({ toggleFullscreen: true })}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="user-menu-trigger"
                    aria-label={t('shell.account.title')}
                  >
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                    <span className="user-name">{user.name}</span>
                    {user.roles?.includes('admin') ? (
                      <span className="admin-badge">{t('shell.admin')}</span>
                    ) : null}
                    <ChevronDownIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>
                    <div className="flex flex-col gap-0.5">
                      <span className="normal-case tracking-normal">{user.name}</span>
                      <span className="break-all text-xs font-normal normal-case tracking-normal text-[var(--kg-text-muted)]">
                        {user.email}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => navigate('/account')}>
                    <UserRound className="me-2 h-4 w-4" aria-hidden="true" />
                    {t('shell.account.title')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleLogout()}>
                    <LogOut className="me-2 h-4 w-4" aria-hidden="true" />
                    {t('shell.sign_out')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                className="sr-only"
                tabIndex={-1}
                data-keymap-id="sign-out"
                aria-label={t('shell.sign_out')}
                onClick={() => void handleLogout()}
              />
            </div>
          </header>

          <div
            className="kg-shell-workspace"
            data-ai-mode={isAiPage ? 'page' : 'panel'}
            data-ai-position={aiPanel.position}
          >
            <div className="kg-shell-main">
              {isAiPage ? null : (
                <div className="shell-body">
                  {isAccountPage ? (
                    <Layout title={t('shell.account.title')}>
                      <LayoutMain>
                        <AccountPage />
                      </LayoutMain>
                    </Layout>
                  ) : !appRoute ? (
                    <Layout title={t('shell.not_found')}>
                      <LayoutMain>
                        <Alert variant="warning">{t('shell.app_not_found')}</Alert>
                      </LayoutMain>
                    </Layout>
                  ) : !activeEntry ? (
                    <Layout title={t('shell.apps')}>
                      <LayoutMain>
                        <Alert variant="danger">{t('shell.no_apps')}</Alert>
                      </LayoutMain>
                    </Layout>
                  ) : (
                    <motion.div
                      key={appRoute}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                      className="flex min-h-0 w-full flex-1 flex-col"
                    >
                      <Layout title={activeEntry.title}>
                        <LayoutMenu app={appRoute} refreshRevision={viewRevision} />
                        <LayoutMain>
                          {error ? <Alert variant="danger">{error}</Alert> : null}
                          <ViewHost
                            hostApp={appRoute}
                            refreshRevision={viewRevision}
                            onerror={(message) => setError(message)}
                          />
                        </LayoutMain>
                      </Layout>
                    </motion.div>
                  )}
                </div>
              )}
              <Terminal />
            </div>
            <AiChatDock
              mode={isAiPage ? 'page' : aiPanelOpen ? 'panel' : 'hidden'}
              position={aiPanel.position}
              onPositionChange={setAiPanelPosition}
              contextPath={isAiPage ? lastPagePath : location.pathname + location.search}
              apps={localizedApps}
              onOpenFullPage={() => navigate('/ai')}
              onBackToPage={() => navigate(lastPagePath)}
              onDockToPanel={() => {
                setAiPanelOpen(true)
                navigate(lastPagePath)
              }}
              onClose={() => setAiPanelOpen(false)}
              onOpenSettings={() => {
                setAiPanelOpen(false)
                navigate('/settings/ai')
              }}
            />
          </div>
          <ConfirmHost />
          <CommandPalette
            open={paletteOpen}
            onOpenChange={setPaletteOpen}
            apps={visibleApps}
            onNavigate={(route) => {
              const targetApp = route.split('/')[0]
              if (appRoute && targetApp === appRoute) {
                navigateApp(appPath(route))
                return
              }
              navigate(`/${route}`)
            }}
          />
        </div>
      </KeymapProvider>
        </PlacementGate>
      </PlacementProvider>
    </AuthProvider>
  )
}

function PlacementGate({ children }: { children: React.ReactNode }) {
  const { ready, needsWelcome } = usePlacement()
  if (ready && needsWelcome) return <WelcomePlacement />
  return <>{children}</>
}

export default function App() {
  return (
    <BrowserRouter basename="/app">
      <Routes>
        <Route path="/" element={<Navigate to={homeShellPath()} replace />} />
        <Route path="/pub/:app/:view/*" element={<PublicViewHost />} />
        <Route path="/pub/:app/:view" element={<PublicViewHost />} />
        <Route path="/ai" element={<Shell />} />
        <Route path="/account" element={<Shell />} />
        <Route path="/:app/*" element={<Shell />} />
        <Route path="/:app" element={<Shell />} />
        <Route path="*" element={<Navigate to={homeShellPath()} replace />} />
      </Routes>
      <DebugBar />
    </BrowserRouter>
  )
}
