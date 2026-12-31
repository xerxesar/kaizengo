import manifest from 'tinyasr-react/manifest.json'

/** Shared multilingual pack used for both English and Persian. */
export const AI_VOICE_MODEL_ID = 'en-fa'

export type AiVoiceLanguage = 'en' | 'fa'

export const AI_HOTWORD_METADATA_KEY = 'hotword'
export const AI_HOTWORD_DETAILS_KEY = 'hotwordDetails'

export type HotwordSource = 'voice' | 'text'

export type HotwordDetails = {
  source: HotwordSource
  input: string
  intent: string
  action: string
}

export function hotwordMessageInput(details: HotwordDetails) {
  const input = details.input.trim()
  return {
    role: 'user' as const,
    content: [{ type: 'text' as const, text: input }],
    metadata: {
      custom: {
        [AI_HOTWORD_METADATA_KEY]: true,
        [AI_HOTWORD_DETAILS_KEY]: {
          source: details.source,
          input,
          intent: details.intent,
          action: details.action,
        },
      },
    },
    startRun: false as const,
  }
}

export function hotwordDetailsOf(message: unknown): HotwordDetails | null {
  if (!message || typeof message !== 'object') return null
  const metadata = (message as { metadata?: unknown }).metadata
  if (!metadata || typeof metadata !== 'object') return null
  const custom = (metadata as { custom?: unknown }).custom
  if (!custom || typeof custom !== 'object') return null
  const raw = (custom as Record<string, unknown>)[AI_HOTWORD_DETAILS_KEY]
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  if (rec.source !== 'voice' && rec.source !== 'text') return null
  if (
    typeof rec.input !== 'string' ||
    typeof rec.intent !== 'string' ||
    typeof rec.action !== 'string'
  ) {
    return null
  }
  return {
    source: rec.source,
    input: rec.input,
    intent: rec.intent,
    action: rec.action,
  }
}

/** Whether a stored/UI assistant message was a local hotword command rather than a chat turn. */
export function isHotwordMessage(message: unknown): boolean {
  if (!message || typeof message !== 'object') return false
  const metadata = (message as { metadata?: unknown }).metadata
  if (!metadata || typeof metadata !== 'object') return false
  const custom = (metadata as { custom?: unknown }).custom
  if (!custom || typeof custom !== 'object') return false
  return (custom as Record<string, unknown>)[AI_HOTWORD_METADATA_KEY] === true
}

export const AI_VOICE_DEFAULT_LANGUAGE: AiVoiceLanguage = 'fa'
export const AI_VOICE_LANGUAGE_KEY = 'kaizengo:ai.voiceLanguage'
export const AI_VOICE_LANGUAGE_EVENT = 'kaizengo:ai-voice-language'

export function loadAiVoiceLanguage(): AiVoiceLanguage {
  try {
    const stored = localStorage.getItem(AI_VOICE_LANGUAGE_KEY)
    if (stored === 'en' || stored === 'fa') return stored
  } catch {
    /* ignore unavailable storage */
  }
  return AI_VOICE_DEFAULT_LANGUAGE
}

export function saveAiVoiceLanguage(language: AiVoiceLanguage) {
  try {
    localStorage.setItem(AI_VOICE_LANGUAGE_KEY, language)
  } catch {
    /* ignore quota */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<{ language: AiVoiceLanguage }>(AI_VOICE_LANGUAGE_EVENT, {
        detail: { language },
      }),
    )
  }
}

const CACHE_NAME = 'tinyasr-js-models-v1'
const CACHE_KEY_PREFIX = 'https://tinyasr-js.invalid/'

type VoiceAsset = { sha256: string; bytes: number }

type VoiceManifest = {
  languageDetector: VoiceAsset
  vad: VoiceAsset
  models: Array<{ id: string; file: VoiceAsset }>
}

const voiceManifest = manifest as unknown as VoiceManifest
const voiceModel = voiceManifest.models.find((model) => model.id === AI_VOICE_MODEL_ID)
const voiceAssets: VoiceAsset[] = voiceModel
  ? [voiceManifest.languageDetector, voiceManifest.vad, voiceModel.file]
  : []

/** Approximate one-time download size (language detector, VAD and speech model). */
export const AI_VOICE_DOWNLOAD_BYTES = voiceAssets.reduce((sum, asset) => sum + asset.bytes, 0)

/** Whether the detector and speech model assets are already stored in browser Cache Storage. */
export async function areVoiceAssetsCached(): Promise<boolean> {
  if (voiceAssets.length === 0 || typeof caches === 'undefined') return false
  try {
    const cache = await caches.open(CACHE_NAME)
    for (const asset of voiceAssets) {
      if (!(await cache.match(CACHE_KEY_PREFIX + asset.sha256))) return false
    }
    return true
  } catch {
    return false
  }
}
