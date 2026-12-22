import { useMemo } from 'react'
import { t } from '../i18n-context'
import type { KeymapBinding } from './types'
import './keymap.css'

type Props = {
  bindings: KeymapBinding[]
  effectiveKeys: (id: string, fallback: string) => string
  formatHotkey: (hotkey: string) => string
  onClose?: () => void
}

type Hint = {
  id: string
  keys: string
  label: string
}

type HintGroup = {
  id: string
  label: string
  hints: Hint[]
}

const GROUP_ORDER = [
  'keymap.group.navigation',
  'keymap.group.search',
  'keymap.group.data',
  'keymap.group.shell',
]

function translate(key: string, fallback: string): string {
  const translated = t(key)
  return translated !== key ? translated : fallback
}

function labelFor(binding: KeymapBinding): string {
  if (binding.labelKey) {
    const translated = t(binding.labelKey)
    if (translated !== binding.labelKey) return translated
  }
  return binding.label || binding.id
}

function groupFor(binding: KeymapBinding): { id: string; label: string } {
  if (binding.groupKey) {
    return {
      id: binding.groupKey,
      label: translate(binding.groupKey, binding.group || binding.groupKey),
    }
  }
  if (binding.group) {
    return { id: binding.group, label: binding.group }
  }
  if (binding.scope === 'global') {
    return {
      id: 'keymap.group.general',
      label: translate('keymap.group.general', 'General'),
    }
  }
  const suffix = binding.app ? `${binding.app} · ${binding.scope}` : binding.scope
  return { id: `scope:${suffix}`, label: suffix }
}

function collectGroups(
  bindings: KeymapBinding[],
  effectiveKeys: Props['effectiveKeys'],
): HintGroup[] {
  const byId = new Map<string, HintGroup>()

  for (const binding of bindings) {
    if (!binding.hint) continue
    const group = groupFor(binding)
    let bucket = byId.get(group.id)
    if (!bucket) {
      bucket = { id: group.id, label: group.label, hints: [] }
      byId.set(group.id, bucket)
    }
    bucket.hints.push({
      id: binding.id,
      keys: effectiveKeys(binding.id, binding.keys),
      label: labelFor(binding),
    })
  }

  return [...byId.values()].sort((a, b) => {
    const ai = GROUP_ORDER.indexOf(a.id)
    const bi = GROUP_ORDER.indexOf(b.id)
    const ar = ai < 0 ? GROUP_ORDER.length : ai
    const br = bi < 0 ? GROUP_ORDER.length : bi
    return ar - br
  })
}

export function KeymapHints(props: Props) {
  const groups = useMemo(
    () => collectGroups(props.bindings, props.effectiveKeys),
    [props.bindings, props.effectiveKeys],
  )
  const total = groups.reduce((sum, group) => sum + group.hints.length, 0)

  return (
    <div
      className="kg-keymap-hints"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kg-keymap-hints-title"
      onClick={props.onClose}
    >
      <div className="kg-keymap-hints-panel" onClick={(e) => e.stopPropagation()}>
        <header className="kg-keymap-hints-header">
          <div className="kg-keymap-hints-heading">
            <span className="kg-keymap-hints-eyebrow">Shortcut reference</span>
            <h2 id="kg-keymap-hints-title" className="kg-keymap-hints-title">
              Keyboard shortcuts
            </h2>
            <p className="kg-keymap-hints-subtitle">
              {total} shortcut{total === 1 ? '' : 's'} available in the current context
            </p>
          </div>
          <button
            type="button"
            className="kg-keymap-hints-close-btn"
            aria-label="Close shortcut hints"
            onClick={props.onClose}
          >
            ×
          </button>
        </header>

        <div className="kg-keymap-hints-body">
          {groups.length ? (
            <div className="kg-keymap-hints-groups">
              {groups.map((group) => (
                <section key={group.id} className="kg-keymap-hints-group" aria-label={group.label}>
                  <div className="kg-keymap-hints-group-head">
                    <h3 className="kg-keymap-hints-group-title">{group.label}</h3>
                    <span className="kg-keymap-hints-group-count">{group.hints.length}</span>
                  </div>
                  <ul className="kg-keymap-hints-list">
                    {group.hints.map((hint) => (
                      <li key={hint.id} className="kg-keymap-hint-row">
                        <span className="kg-keymap-hint-label">{hint.label}</span>
                        <kbd>{props.formatHotkey(hint.keys)}</kbd>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <div className="kg-keymap-hints-empty">No shortcuts available.</div>
          )}
        </div>

        <footer className="kg-keymap-hints-footer">
          <span>
            Press <kbd>{props.formatHotkey('alt+f1')}</kbd> or <kbd>Esc</kbd> to close
          </span>
          <span>Running any shortcut closes this overlay</span>
        </footer>
      </div>
    </div>
  )
}
