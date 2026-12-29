import { useSyncExternalStore } from 'react'

export type MenuDisplay = 'top' | 'sidebar'

const STORAGE_KEY = 'kaizengo:menu-display'
const EVENT = 'kaizengo:menu-display'
const DEFAULT_MENU_DISPLAY: MenuDisplay = 'top'

const listeners = new Set<() => void>()
let windowBound = false

function isMenuDisplay(value: unknown): value is MenuDisplay {
  return value === 'top' || value === 'sidebar'
}

function emit() {
  for (const listener of listeners) listener()
}

function bindWindowListeners() {
  if (windowBound || typeof window === 'undefined') return
  windowBound = true
  window.addEventListener(EVENT, emit)
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) emit()
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  bindWindowListeners()
  return () => {
    listeners.delete(listener)
  }
}

/** Current menu placement preference (persisted locally per browser). */
export function getMenuDisplay(): MenuDisplay {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (isMenuDisplay(saved)) return saved
  } catch {
    /* private mode / storage disabled */
  }
  return DEFAULT_MENU_DISPLAY
}

/** Persist and broadcast the app menu placement preference. */
export function setMenuDisplay(display: MenuDisplay): void {
  try {
    localStorage.setItem(STORAGE_KEY, display)
  } catch {
    /* private mode / storage disabled */
  }
  if (typeof window === 'undefined') {
    emit()
    return
  }
  bindWindowListeners()
  window.dispatchEvent(new Event(EVENT))
}

export function toggleMenuDisplay(): MenuDisplay {
  const next: MenuDisplay = getMenuDisplay() === 'sidebar' ? 'top' : 'sidebar'
  setMenuDisplay(next)
  return next
}

/** React hook for the menu placement preference. */
export function useMenuDisplay(): [MenuDisplay, (display: MenuDisplay) => void] {
  const display = useSyncExternalStore(subscribe, getMenuDisplay, () => DEFAULT_MENU_DISPLAY)
  return [display, setMenuDisplay]
}
