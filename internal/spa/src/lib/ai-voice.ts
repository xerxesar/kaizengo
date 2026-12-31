import manifest from 'tinyasr-react/manifest.json'

/** Shared multilingual pack used for both English and Persian. */
export const AI_VOICE_MODEL_ID = 'en-fa'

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
