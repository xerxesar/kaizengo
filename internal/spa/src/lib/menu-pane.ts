import { useSyncExternalStore } from 'react'

export type MenuPaneState = {
  open: boolean
  widthPx: number
  autoHide: boolean
  edgeReveal: boolean
}

export const MENU_PANE_WIDTH_MIN = 180
export const MENU_PANE_WIDTH_DEFAULT = 264

const STORAGE_KEY = 'kaizengo:menu-pane'
const LEGACY_OPEN_KEY = 'kaizengo:menu-pane-open'
const EVENT = 'kaizengo:menu-pane'

const DEFAULT_STATE: MenuPaneState = {
  open: true,
  widthPx: MENU_PANE_WIDTH_DEFAULT,
  autoHide: false,
  edgeReveal: false,
}

const listeners = new Set<() => void>()
let windowBound = false

function normalizeState(value: Partial<MenuPaneState> | null | undefined): MenuPaneState {
  const open = typeof value?.open === 'boolean' ? value.open : DEFAULT_STATE.open
  const width =
    typeof value?.widthPx === 'number' &&
    Number.isFinite(value.widthPx) &&
    value.widthPx >= MENU_PANE_WIDTH_MIN
      ? Math.round(value.widthPx)
      : DEFAULT_STATE.widthPx
  const autoHide = typeof value?.autoHide === 'boolean' ? value.autoHide : DEFAULT_STATE.autoHide
  const edgeReveal =
    typeof value?.edgeReveal === 'boolean' ? value.edgeReveal : DEFAULT_STATE.edgeReveal
  return { open, widthPx: width, autoHide, edgeReveal }
}

function readStoredState(): MenuPaneState {
  if (typeof window === 'undefined') return DEFAULT_STATE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MenuPaneState>
      return normalizeState(parsed)
    }
    const legacy = window.localStorage.getItem(LEGACY_OPEN_KEY)
    if (legacy === '0' || legacy === 'false') {
      return { ...DEFAULT_STATE, open: false }
    }
  } catch {
    /* private mode / storage disabled */
  }
  return DEFAULT_STATE
}

let state: MenuPaneState = readStoredState()

function emit() {
  for (const listener of listeners) listener()
}

function bindWindowListeners() {
  if (windowBound || typeof window === 'undefined') return
  windowBound = true
  window.addEventListener(EVENT, emit)
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === LEGACY_OPEN_KEY) {
      state = readStoredState()
      emit()
    }
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  bindWindowListeners()
  return () => {
    listeners.delete(listener)
  }
}

function writeState(next: MenuPaneState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* private mode / storage disabled */
  }
}

function updateState(patch: Partial<MenuPaneState>): MenuPaneState {
  state = normalizeState({ ...state, ...patch })
  if (typeof window !== 'undefined') {
    writeState(state)
    bindWindowListeners()
    window.dispatchEvent(new Event(EVENT))
  } else {
    emit()
  }
  return state
}

export function getMenuPaneState(): MenuPaneState {
  return state
}

/** React hook for the app-menu pane state (visibility and width). */
export function useMenuPaneState(): MenuPaneState {
  return useSyncExternalStore(subscribe, getMenuPaneState, () => DEFAULT_STATE)
}

/** Whether the app-menu pane is shown (persisted locally). */
export function getMenuPaneOpen(): boolean {
  return state.open
}

export function setMenuPaneOpen(open: boolean): void {
  updateState({ open })
}

export function setMenuPaneWidth(widthPx: number): void {
  updateState({ widthPx })
}

/** Auto-hide the sidebar when the pointer leaves it (persisted locally). */
export function setMenuPaneAutoHide(autoHide: boolean): void {
  updateState({ autoHide })
}

/** Reveal the sidebar when the pointer touches the screen edge (persisted locally). */
export function setMenuPaneEdgeReveal(edgeReveal: boolean): void {
  updateState({ edgeReveal })
}

export function toggleMenuPaneOpen(): boolean {
  const next = !state.open
  setMenuPaneOpen(next)
  return next
}

/** React hook for the app-menu pane visibility. */
export function useMenuPaneOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(subscribe, getMenuPaneOpen, () => DEFAULT_STATE.open)
  return [open, setMenuPaneOpen]
}
