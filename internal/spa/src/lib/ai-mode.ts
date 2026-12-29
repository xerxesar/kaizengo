export type AiMode = 'plan' | 'action'

export const AI_MODE_KEY = 'kaizengo:ai.mode'

export function loadAiMode(): AiMode {
  try {
    return localStorage.getItem(AI_MODE_KEY) === 'plan' ? 'plan' : 'action'
  } catch {
    return 'action'
  }
}

export function saveAiMode(mode: AiMode) {
  try {
    localStorage.setItem(AI_MODE_KEY, mode)
  } catch {
    /* ignore quota */
  }
}
