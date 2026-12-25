export const AI_PANEL_STATE_KEY = 'kaizengo:ai.panel'
export const AI_PANEL_STATE_EVENT = 'kaizengo:ai-panel-state'
export const AI_PANEL_HEIGHT_MIN = 180
export const AI_PANEL_HEIGHT_DEFAULT = Math.round(
  typeof window !== 'undefined' ? Math.min(window.innerHeight * 0.55, 560) : 420,
)
export const AI_PANEL_WIDTH_MIN = 280
export const AI_PANEL_WIDTH_DEFAULT = Math.round(
  typeof window !== 'undefined'
    ? Math.min(Math.max(380, window.innerWidth * 0.34), 520)
    : 420,
)

export type AiDockPosition = 'bottom' | 'left' | 'right'

export type AiPanelState = {
  open: boolean
  heightPx: number
  widthPx: number
  position: AiDockPosition
}

function normalizePosition(value: unknown): AiDockPosition {
  return value === 'left' || value === 'right' ? value : 'bottom'
}

function fallback(): AiPanelState {
  return {
    open: false,
    heightPx: AI_PANEL_HEIGHT_DEFAULT,
    widthPx: AI_PANEL_WIDTH_DEFAULT,
    position: 'bottom',
  }
}

export function loadAiPanelState(): AiPanelState {
  const base = fallback()
  try {
    const raw = localStorage.getItem(AI_PANEL_STATE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<AiPanelState>
    return {
      open: !!parsed.open,
      heightPx:
        typeof parsed.heightPx === 'number' && parsed.heightPx >= AI_PANEL_HEIGHT_MIN
          ? parsed.heightPx
          : base.heightPx,
      widthPx:
        typeof parsed.widthPx === 'number' && parsed.widthPx >= AI_PANEL_WIDTH_MIN
          ? parsed.widthPx
          : base.widthPx,
      position: normalizePosition(parsed.position),
    }
  } catch {
    return base
  }
}

export function saveAiPanelState(state: AiPanelState) {
  try {
    localStorage.setItem(AI_PANEL_STATE_KEY, JSON.stringify(state))
  } catch {
    /* ignore quota */
  }
}

export function saveAiPanelSize(size: { heightPx?: number; widthPx?: number }) {
  const current = loadAiPanelState()
  const next: AiPanelState = {
    ...current,
    ...(typeof size.heightPx === 'number' ? { heightPx: Math.round(size.heightPx) } : {}),
    ...(typeof size.widthPx === 'number' ? { widthPx: Math.round(size.widthPx) } : {}),
  }
  saveAiPanelState(next)
  return next
}

function commit(next: AiPanelState) {
  saveAiPanelState(next)
  window.dispatchEvent(new CustomEvent<AiPanelState>(AI_PANEL_STATE_EVENT, { detail: next }))
  return next
}

export function setAiPanelOpen(open: boolean) {
  return commit({ ...loadAiPanelState(), open })
}

export function setAiPanelPosition(position: AiDockPosition) {
  return commit({ ...loadAiPanelState(), position: normalizePosition(position) })
}

export function toggleAiPanel() {
  return setAiPanelOpen(!loadAiPanelState().open)
}
