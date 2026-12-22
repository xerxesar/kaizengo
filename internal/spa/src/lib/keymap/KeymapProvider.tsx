import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { currentAppRoute } from '@/lib/menu-route'
import { t } from '@/lib/i18n-context'
import { fetchKeymap } from './client'
import { runKeymapAction } from './actions'
import { KeymapContext } from './context'
import { KeymapHints } from './KeymapHints'
import { useFormatHotkey, useHotkeys, useHotkeyStore } from './hotkeys'
import { isKeymapRecording } from './recording'
import { keymapHotkeyStore } from './store'
import {
  clearAllKeymapOverrides,
  clearKeymapOverride,
  getKeymapOverrides,
  setKeymapOverride,
} from './storage'
import type { KeymapBinding, KeymapCatalog, KeymapScope } from './types'

function scopeActive(scope: KeymapScope, route: string, app: string): boolean {
  switch (scope) {
    case 'global':
      return true
    case 'app':
    case 'view':
      return route.length > 0 && route === app
    default:
      return true
  }
}

function labelFor(binding: KeymapBinding): string {
  if (binding.labelKey) {
    const translated = t(binding.labelKey)
    if (translated !== binding.labelKey) return translated
  }
  return binding.label || binding.id
}

export function KeymapProvider({ children }: { children?: ReactNode }) {
  const [catalog, setCatalog] = useState<KeymapCatalog | null>(null)
  const [overrides, setOverrides] = useState(getKeymapOverrides())
  const [hintsVisible, setHintsVisible] = useState(false)
  const [recordingPaused, setRecordingPaused] = useState(false)

  const formatHotkey = useFormatHotkey()
  useHotkeyStore({ store: keymapHotkeyStore })

  const bindings = useMemo(() => {
    if (!catalog) return [] as KeymapBinding[]
    const disabled = new Set(catalog.disable)
    return catalog.bindings.filter((b) => !disabled.has(b.id))
  }, [catalog])

  function effectiveKeys(id: string, fallback: string) {
    return overrides[id] ?? fallback
  }

  function reloadOverrides() {
    setOverrides(getKeymapOverrides())
  }

  useEffect(() => {
    const onKeymap = () => reloadOverrides()
    const onRecording = (e: Event) => {
      setRecordingPaused((e as CustomEvent<{ active?: boolean }>).detail?.active ?? false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        setHintsVisible(false)
        return
      }
      if ((e.key !== 'F1' && e.code !== 'F1') || !e.altKey || isKeymapRecording()) return
      if (e.repeat) {
        e.preventDefault()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      setHintsVisible((visible) => !visible)
    }
    const hideOnHide = () => {
      if (document.hidden) setHintsVisible(false)
    }

    window.addEventListener('kaizengo:keymap', onKeymap)
    window.addEventListener('kaizengo:keymap-recording', onRecording)
    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('visibilitychange', hideOnHide)

    void fetchKeymap()
      .then(setCatalog)
      .catch(() => setCatalog({ disable: [], bindings: [] }))

    return () => {
      window.removeEventListener('kaizengo:keymap', onKeymap)
      window.removeEventListener('kaizengo:keymap-recording', onRecording)
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('visibilitychange', hideOnHide)
    }
  }, [])

  useHotkeys({
    store: keymapHotkeyStore,
    commands: bindings.map((binding) => ({
      id: binding.id,
      hotkey: effectiveKeys(binding.id, binding.keys),
      label: labelFor(binding),
      category: binding.app,
      scopes: ['*'],
      enabled: () =>
        !recordingPaused && scopeActive(binding.scope, currentAppRoute(), binding.app),
      options: {
        preventDefault: true,
        enableOnFormTags: binding.inForm ? true : false,
      },
      action: () => {
        setHintsVisible(false)
        runKeymapAction(binding.action)
      },
    })),
  })

  const ctx = {
    catalog,
    bindings,
    effectiveKeys,
    overrides,
    hintsVisible,
    setOverride: (id: string, keys: string) => {
      setKeymapOverride(id, keys)
      reloadOverrides()
    },
    clearOverride: (id: string) => {
      clearKeymapOverride(id)
      reloadOverrides()
    },
    clearAllOverrides: () => {
      clearAllKeymapOverrides()
      reloadOverrides()
    },
  }

  return (
    <KeymapContext.Provider value={ctx}>
      {children}
      {hintsVisible && bindings.length
        ? createPortal(
            <KeymapHints
              bindings={bindings}
              effectiveKeys={effectiveKeys}
              formatHotkey={formatHotkey}
              onClose={() => setHintsVisible(false)}
            />,
            document.body,
          )
        : null}
    </KeymapContext.Provider>
  )
}

export { labelFor as keymapLabelFor }
