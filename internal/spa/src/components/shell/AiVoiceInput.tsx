import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAui } from '@assistant-ui/react'
import { Loader2, Mic } from 'lucide-react'
import {
  createTinyASR,
  detectLanguage,
  getCapabilities,
  type Progress,
  type Session,
  type TinyASR,
} from 'tinyasr-react'
import { showToast } from '@/components/ui/toast'
import { requestConfirm } from '@/lib/confirm'
import { t } from '@/lib/i18n-context'
import {
  AI_VOICE_DOWNLOAD_BYTES,
  AI_VOICE_MODEL_ID,
  areVoiceAssetsCached,
  hotwordMessageInput,
  loadAiVoiceLanguage,
  saveAiVoiceLanguage,
  type AiVoiceLanguage,
  type HotwordDetails,
  type HotwordSource,
} from '@/lib/ai-voice'
import { currentAppRoute } from '@/lib/menu-route'
import {
  APP_SHORTCUTS,
  normalizeCommandText,
  parseOpenIntent,
  resolveVoiceNavigation,
  type VoiceNavigationResult,
} from '@/lib/ai-voice-navigation'

const DEFAULT_LANGUAGE = 'fa' as const
const DETECT_STEPS: ReadonlyArray<readonly [seconds: number, minConfidence: number]> = [
  [1.5, 0.8],
  [2.5, 0.7],
  [5, 0.6],
  [10, 0.55],
  [20, 0.5],
]
type VoiceLanguage = 'en' | 'fa'

type Phase =
  | 'idle'
  | 'preparing'
  | 'confirming'
  | 'loading'
  | 'recording'
  | 'switching'
  | 'stopping'

type AudioCollect = {
  active: boolean
  chunks: Float32Array[]
  total: number
  sampleRate: number
  nextCheck: number
  stepIndex: number
  busy: boolean
}

export type VoiceCommand =
  | { type: 'send' }
  | { type: 'remove' }
  | { type: 'removeAll' }
  | { type: 'language'; language: VoiceLanguage }
  | { type: 'toggleLanguage' }
  | { type: 'openApp'; route: string }

const SEND_PHRASES = [
  'send',
  'send it',
  'send message',
  'submit',
  'ارسال',
  'ارسال کن',
  'ارسالش کن',
  'بفرست',
  'بفرستش',
  'بفرستید',
]

const REMOVE_PHRASES = [
  'remove',
  'remove last',
  'remove word',
  'delete',
  'delete last',
  'delete word',
  'undo',
  'حذف',
  'حذف کن',
  'حذفش کن',
  'پاک کن',
  'پاکش کن',
  'آخرین کلمه را حذف کن',
  'آخرین کلمه رو حذف کن',
  'کلمه آخر را حذف کن',
  'کلمه آخر رو حذف کن',
]

const REMOVE_ALL_PHRASES = [
  'remove all',
  'remove everything',
  'delete all',
  'delete everything',
  'clear',
  'clear all',
  'حذف همه',
  'همه را حذف کن',
  'همه رو حذف کن',
  'همه را پاک کن',
  'همه رو پاک کن',
  'پاک کن همه',
  'پاک کردن همه',
  'خالی کن',
]

const ENGLISH_PHRASES = [
  'english',
  'in english',
  'english please',
  'speak english',
  'switch to english',
  'change language to english',
  'change language english',
  'زبان انگلیسی',
  'زبان انگلیسی کن',
  'انگلیسی',
  'به انگلیسی',
  'انگلیسی لطفا',
  'انگلیسی صحبت کن',
  'به زبان انگلیسی',
  'به انگلیسی تغییر بده',
  'تغییر زبان به انگلیسی',
  'زبان را انگلیسی کن',
  'زبان رو انگلیسی کن',
  'زبان را انگلیسی',
  'زبان رو انگلیسی',
  'زبان را به انگلیسی کن',
  'زبان رو به انگلیسی کن',
  'زبان را به انگلیسی تغییر بده',
  'زبان رو به انگلیسی تغییر بده',
]

const PERSIAN_PHRASES = [
  'persian',
  'farsi',
  'in persian',
  'in farsi',
  'persian please',
  'farsi please',
  'speak persian',
  'switch to persian',
  'switch to farsi',
  'change language to persian',
  'change language to farsi',
  'زبان فارسی',
  'زبان فارسی کن',
  'فارسی',
  'به فارسی',
  'فارسی لطفا',
  'فارسی صحبت کن',
  'به زبان فارسی',
  'به فارسی تغییر بده',
  'تغییر زبان به فارسی',
  'زبان را فارسی کن',
  'زبان رو فارسی کن',
  'زبان را فارسی',
  'زبان رو فارسی',
  'زبان را به فارسی کن',
  'زبان رو به فارسی کن',
  'زبان را به فارسی تغییر بده',
  'زبان رو به فارسی تغییر بده',
]

const TOGGLE_LANGUAGE_PHRASES = [
  'change language',
  'switch language',
  'تغییر زبان',
  'زبان را عوض کن',
  'زبان رو عوض کن',
  'زبان را تغییر بده',
  'زبان رو تغییر بده',
  'عوض کردن زبان',
]

function openAppPhrases(alias: string): string[] {
  return [
    `open ${alias}`,
    `open the ${alias} app`,
    `open ${alias} app`,
    `go to ${alias}`,
    `show ${alias}`,
    `navigate to ${alias}`,
    `${alias} را باز کن`,
    `${alias} رو باز کن`,
    `اپ ${alias} را باز کن`,
    `اپ ${alias} رو باز کن`,
    `برنامه ${alias} را باز کن`,
    `برنامه ${alias} رو باز کن`,
    `برو به ${alias}`,
    `برو به اپ ${alias}`,
    `باز کن ${alias}`,
    `نمایش بده ${alias}`,
  ]
}

function buildCommandMap(): Map<string, VoiceCommand> {
  const map = new Map<string, VoiceCommand>()
  for (const phrase of SEND_PHRASES) map.set(normalizeCommandText(phrase), { type: 'send' })
  for (const phrase of REMOVE_PHRASES) map.set(normalizeCommandText(phrase), { type: 'remove' })
  for (const phrase of REMOVE_ALL_PHRASES) map.set(normalizeCommandText(phrase), { type: 'removeAll' })
  for (const phrase of ENGLISH_PHRASES) {
    map.set(normalizeCommandText(phrase), { type: 'language', language: 'en' })
  }
  for (const phrase of PERSIAN_PHRASES) {
    map.set(normalizeCommandText(phrase), { type: 'language', language: 'fa' })
  }
  for (const phrase of TOGGLE_LANGUAGE_PHRASES) {
    map.set(normalizeCommandText(phrase), { type: 'toggleLanguage' })
  }
  for (const app of APP_SHORTCUTS) {
    for (const alias of app.aliases) {
      for (const phrase of openAppPhrases(alias)) {
        map.set(normalizeCommandText(phrase), { type: 'openApp', route: app.route })
      }
    }
  }
  return map
}

const VOICE_COMMANDS = buildCommandMap()
const VOICE_COMMAND_KEYS = Array.from(VOICE_COMMANDS.keys())

export function matchVoiceCommand(text: string): VoiceCommand | null {
  const normalized = normalizeCommandText(text)
  if (!normalized) return null
  const command = VOICE_COMMANDS.get(normalized)
  return command ? { ...command } : null
}

function voiceLanguageName(language: AiVoiceLanguage): string {
  return t(language === 'fa' ? 'shell.ai.voice_language_fa' : 'shell.ai.voice_language_en')
}

export function commandHotwordDetails(
  command: VoiceCommand,
  rawText: string,
  source: HotwordSource,
  options?: {
    currentLanguage?: AiVoiceLanguage
    intent?: string
    action?: string
  },
): HotwordDetails {
  const input = rawText.trim()
  if (command.type === 'openApp') {
    const path = `/${command.route}`
    return {
      source,
      input,
      intent:
        options?.intent ?? t('shell.ai.hotword_intent_open_app', command.route),
      action:
        options?.action ?? t('shell.ai.hotword_action_navigate', path),
    }
  }
  if (command.type === 'send') {
    return {
      source,
      input,
      intent: options?.intent ?? t('shell.ai.hotword_intent_send'),
      action: options?.action ?? t('shell.ai.hotword_action_send'),
    }
  }
  if (command.type === 'remove') {
    return {
      source,
      input,
      intent: options?.intent ?? t('shell.ai.hotword_intent_remove'),
      action: options?.action ?? t('shell.ai.hotword_action_remove'),
    }
  }
  if (command.type === 'removeAll') {
    return {
      source,
      input,
      intent: options?.intent ?? t('shell.ai.hotword_intent_remove_all'),
      action: options?.action ?? t('shell.ai.hotword_action_remove_all'),
    }
  }
  const current = options?.currentLanguage ?? loadAiVoiceLanguage()
  const target: AiVoiceLanguage =
    command.type === 'language'
      ? command.language
      : current === 'fa'
        ? 'en'
        : 'fa'
  const languageName = voiceLanguageName(target)
  return {
    source,
    input,
    intent:
      options?.intent ?? t('shell.ai.hotword_intent_language', languageName),
    action:
      options?.action ?? t('shell.ai.hotword_action_language', languageName),
  }
}

export function navigationHotwordDetails(
  rawText: string,
  target: string,
  path: string,
  source: HotwordSource,
): HotwordDetails {
  return {
    source,
    input: rawText.trim(),
    intent: t('shell.ai.hotword_intent_open_page', target || rawText.trim()),
    action: t('shell.ai.hotword_action_navigate', path),
  }
}

function hasLongerCommand(prefix: string): boolean {
  const stem = `${prefix} `
  return VOICE_COMMAND_KEYS.some((key) => key.startsWith(stem))
}

export type AiVoiceUiState = {
  active: boolean
  listening: boolean
  busy: boolean
  status: string
  draft: string
}

type Props = {
  onStateChange?: (state: AiVoiceUiState) => void
}

function joinSpeech(prefix: string, speech: string): string {
  const part = speech.trim()
  if (!part) return prefix
  if (!prefix) return part
  return /\s$/.test(prefix) ? `${prefix}${part}` : `${prefix} ${part}`
}

function concatChunks(chunks: Float32Array[], total: number): Float32Array {
  const merged = new Float32Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

function formatMegabytes(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`
}

function voiceErrorMessage(error: unknown): string {
  const candidate = error as { code?: string; message?: string } | null
  switch (candidate?.code) {
    case 'MIC_PERMISSION_DENIED':
      return t('shell.ai.voice_mic_denied')
    case 'MIC_UNAVAILABLE':
      return t('shell.ai.voice_mic_unavailable')
    case 'UNSUPPORTED_BROWSER':
      return t('shell.ai.voice_unsupported')
    case 'MODEL_DOWNLOAD_FAILED':
    case 'MODEL_INTEGRITY_FAILED':
    case 'MODEL_INCOMPATIBLE':
      return t('shell.ai.voice_model_failed')
    case 'AUDIO_OVERRUN':
      return t('shell.ai.voice_too_slow')
    default:
      return t('shell.ai.voice_error', candidate?.message || String(error))
  }
}

/**
 * Browser speech-to-text for the assistant composer, powered by TinyASR.
 * Recognition starts in Persian with the shared en-fa pack; TinyLID detects
 * English while speaking and switches the decoder automatically. Audio stays
 * on-device and model downloads are requested only when assets are not cached.
 */
export function AiVoiceInput({ onStateChange }: Props) {
  const aui = useAui()
  const navigate = useNavigate()
  const capabilities = useMemo(() => getCapabilities(), [])
  const supported = capabilities.supported && capabilities.microphone && capabilities.audioWorklet
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState<Progress | undefined>(undefined)
  const [detectProgress, setDetectProgress] = useState<Progress | undefined>(undefined)
  const [draft, setDraft] = useState('')
  const phaseRef = useRef<Phase>('idle')
  const runIdRef = useRef(0)
  const sessionSeqRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const engineRef = useRef<TinyASR | null>(null)
  const engineLanguageRef = useRef<VoiceLanguage>(DEFAULT_LANGUAGE)
  const sessionRef = useRef<Session | null>(null)
  const prefixRef = useRef('')
  const baseTextRef = useRef('')
  const liveFinalRef = useRef('')
  const seenSegmentsRef = useRef<Set<string>>(new Set())
  const commandSeenRef = useRef(false)
  const handledPartialKeyRef = useRef<string | null>(null)
  const suppressFinalRef = useRef(false)
  const pendingPartialRef = useRef<{ timer: number; key: string } | null>(null)
  const currentPartialKeyRef = useRef('')
  const navResultsRef = useRef<Map<string, Promise<VoiceNavigationResult>>>(new Map())
  const detectProgressVisibleRef = useRef(false)
  const collectRef = useRef<AudioCollect>({
    active: false,
    chunks: [],
    total: 0,
    sampleRate: 0,
    nextCheck: 0,
    stepIndex: 0,
    busy: false,
  })

  function updatePhase(next: Phase) {
    phaseRef.current = next
    setPhase(next)
  }

  function applyComposer() {
    const speech = joinSpeech(baseTextRef.current, liveFinalRef.current)
    aui.composer.setText(joinSpeech(prefixRef.current, speech), { origin: 'user' })
  }

  function appendHotwordMessage(details: HotwordDetails) {
    if (details.input.trim()) aui.thread.append(hotwordMessageInput(details))
  }

  function resetSpeechRefs() {
    baseTextRef.current = ''
    liveFinalRef.current = ''
  }

  function clearPendingPartial() {
    const pending = pendingPartialRef.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    pendingPartialRef.current = null
  }

  function resetPartialState() {
    clearPendingPartial()
    handledPartialKeyRef.current = null
    suppressFinalRef.current = false
    currentPartialKeyRef.current = ''
    setDraft('')
  }

  function consumeSuppressedFinal(text: string): boolean {
    if (!suppressFinalRef.current || !handledPartialKeyRef.current) return false
    const handled = handledPartialKeyRef.current
    const key = normalizeCommandText(text)
    suppressFinalRef.current = false
    handledPartialKeyRef.current = null
    clearPendingPartial()
    return !key || key === handled || key.startsWith(`${handled} `)
  }

  function resetCollect() {
    const collect = collectRef.current
    collect.active = false
    collect.chunks = []
    collect.total = 0
    collect.sampleRate = 0
    collect.nextCheck = 0
    collect.stepIndex = 0
    collect.busy = false
  }

  function failVoice(error: unknown, run: number) {
    if (run !== runIdRef.current) return
    abortRef.current = null
    sessionRef.current = null
    resetCollect()
    resetPartialState()
    setDetectProgress(undefined)
    showToast(voiceErrorMessage(error), 'danger')
    setProgress(undefined)
    updatePhase('idle')
  }

  function cancelFlow() {
    runIdRef.current += 1
    sessionSeqRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    const session = sessionRef.current
    sessionRef.current = null
    if (session) void session.cancel()
    resetCollect()
    resetPartialState()
    setProgress(undefined)
    setDetectProgress(undefined)
    if (baseTextRef.current || liveFinalRef.current) {
      aui.composer.setText(prefixRef.current, { origin: 'user' })
    }
    resetSpeechRefs()
    updatePhase('idle')
  }

  async function getEngine(language: VoiceLanguage, run: number): Promise<TinyASR | null> {
    let engine = engineRef.current
    if (engine && engineLanguageRef.current !== language) {
      engineRef.current = null
      await engine.dispose()
      engine = null
    }
    if (engine) return engine
    const controller = new AbortController()
    abortRef.current = controller
    const created = await createTinyASR({
      language,
      model: AI_VOICE_MODEL_ID,
      signal: controller.signal,
      onProgress: (next) => {
        if (run === runIdRef.current) setProgress(next)
      },
    })
    if (run !== runIdRef.current) {
      void created.dispose()
      return null
    }
    engineRef.current = created
    engineLanguageRef.current = language
    return created
  }

  function removeLastDictatedWord() {
    const speech = joinSpeech(baseTextRef.current, liveFinalRef.current).trim()
    if (speech) {
      const words = speech.split(/\s+/)
      words.pop()
      baseTextRef.current = ''
      liveFinalRef.current = words.join(' ')
    } else {
      const prefix = prefixRef.current.trim()
      if (!prefix) return
      const words = prefix.split(/\s+/)
      words.pop()
      prefixRef.current = words.join(' ')
    }
    setDraft('')
    applyComposer()
  }

  function removeAllDictatedText() {
    prefixRef.current = ''
    resetSpeechRefs()
    setDraft('')
    applyComposer()
  }

  function endVoiceSilently(run: number) {
    sessionSeqRef.current += 1
    const session = sessionRef.current
    sessionRef.current = null
    if (session) void session.cancel()
    resetCollect()
    resetPartialState()
    setProgress(undefined)
    setDetectProgress(undefined)
    if (run === runIdRef.current) updatePhase('idle')
  }

  async function switchLanguageManual(language: VoiceLanguage, run: number) {
    if (run !== runIdRef.current) return
    saveAiVoiceLanguage(language as AiVoiceLanguage)
    updatePhase('switching')
    setProgress(undefined)
    resetCollect()
    sessionSeqRef.current += 1
    const previous = sessionRef.current
    sessionRef.current = null
    if (previous) await previous.cancel().catch(() => {})
    if (run !== runIdRef.current) return
    try {
      const engine = await getEngine(language, run)
      if (run !== runIdRef.current || !engine) return
      setProgress(undefined)
      await startLiveSession(run, engine)
    } catch (error) {
      if (run === runIdRef.current) failVoice(error, run)
    }
  }

  async function executeLiveCommand(
    command: VoiceCommand,
    run: number,
    token: number,
    rawText: string,
  ) {
    if (run !== runIdRef.current || token !== sessionSeqRef.current) return
    appendHotwordMessage(
      commandHotwordDetails(command, rawText, 'voice', {
        currentLanguage: engineLanguageRef.current,
      }),
    )
    commandSeenRef.current = true
    setDraft('')
    applyComposer()
    if (command.type === 'remove') {
      resetCollect()
      removeLastDictatedWord()
      return
    }
    if (command.type === 'removeAll') {
      resetCollect()
      removeAllDictatedText()
      return
    }
    if (command.type === 'send') {
      endVoiceSilently(run)
      aui.composer.send()
      return
    }
    if (command.type === 'openApp') {
      endVoiceSilently(run)
      navigate(`/${command.route}`)
      return
    }
    resetCollect()
    if (command.type === 'toggleLanguage') {
      const next: VoiceLanguage = engineLanguageRef.current === 'fa' ? 'en' : 'fa'
      await switchLanguageManual(next, run)
      return
    }
    if (command.language === engineLanguageRef.current) return
    await switchLanguageManual(command.language, run)
  }

  function resolveNavigationCached(rawText: string): Promise<VoiceNavigationResult> {
    const key = normalizeCommandText(rawText)
    let pending = navResultsRef.current.get(key)
    if (!pending) {
      const intent = parseOpenIntent(rawText)
      pending = intent
        ? resolveVoiceNavigation(intent.target, { currentApp: currentAppRoute() })
        : Promise.resolve<VoiceNavigationResult>({ ok: false })
      navResultsRef.current.set(key, pending)
    }
    return pending
  }

  function sendFallbackToAi(text: string, run: number) {
    if (run !== runIdRef.current) return
    const existing = joinSpeech(
      joinSpeech(prefixRef.current, baseTextRef.current),
      liveFinalRef.current,
    )
    const message = joinSpeech(existing, text)
    endVoiceSilently(run)
    aui.composer.setText(message, { origin: 'user' })
    aui.composer.send()
  }

  async function handleDynamicNavigation(
    rawText: string,
    run: number,
    token: number,
    final: boolean,
  ) {
    const key = normalizeCommandText(rawText)
    const result = await resolveNavigationCached(rawText)
    if (run !== runIdRef.current) return
    if (!final) {
      if (token !== sessionSeqRef.current || currentPartialKeyRef.current !== key) return
      if (result.ok) {
        setDraft('')
        appendHotwordMessage(
          navigationHotwordDetails(
            rawText,
            parseOpenIntent(rawText)?.target ?? rawText,
            result.path,
            'voice',
          ),
        )
        endVoiceSilently(run)
        navigate(result.path)
      }
      return
    }
    if (token !== sessionSeqRef.current) return
    setDraft('')
    if (result.ok) {
      appendHotwordMessage(
        navigationHotwordDetails(
          rawText,
          parseOpenIntent(rawText)?.target ?? rawText,
          result.path,
          'voice',
        ),
      )
      endVoiceSilently(run)
      navigate(result.path)
    } else {
      sendFallbackToAi(rawText, run)
    }
  }

  async function startLiveSession(run: number, engine: TinyASR) {
    const token = ++sessionSeqRef.current
    seenSegmentsRef.current = new Set()
    resetPartialState()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const session = await engine.startMicrophone({
        signal: controller.signal,
        onAudio: (samples, sampleRate) => onAudioChunk(run, token, samples, sampleRate),
        onPartial: ({ text }) => {
          if (run !== runIdRef.current || token !== sessionSeqRef.current) return
          const normalized = normalizeCommandText(text)
          currentPartialKeyRef.current = normalized
          const command = matchVoiceCommand(text)
          if (command && command.type !== 'send') {
            const key = normalized
            if (
              (suppressFinalRef.current && handledPartialKeyRef.current === key) ||
              pendingPartialRef.current?.key === key
            ) {
              return
            }
            clearPendingPartial()
            const activate = () => {
              suppressFinalRef.current = true
              handledPartialKeyRef.current = key
              setDraft('')
              void executeLiveCommand(command, run, token, text)
            }
            const delay =
              command.type === 'openApp' ? 220 : hasLongerCommand(key) ? 180 : 0
            if (delay > 0) {
              const timer = window.setTimeout(() => {
                pendingPartialRef.current = null
                if (run === runIdRef.current && token === sessionSeqRef.current) activate()
              }, delay)
              pendingPartialRef.current = { timer, key }
            } else {
              activate()
            }
            return
          }
          clearPendingPartial()
          if (suppressFinalRef.current && handledPartialKeyRef.current) {
            const handled = handledPartialKeyRef.current
            if (!normalized || normalized.startsWith(handled)) return
            suppressFinalRef.current = false
            handledPartialKeyRef.current = null
          }
          if (parseOpenIntent(text)) {
            void handleDynamicNavigation(text, run, token, false)
          }
          setDraft(text)
        },
        onFinal: (segment) => {
          if (run !== runIdRef.current || token !== sessionSeqRef.current) return
          if (seenSegmentsRef.current.has(segment.id)) return
          seenSegmentsRef.current.add(segment.id)
          if (consumeSuppressedFinal(segment.text)) {
            setDraft('')
            currentPartialKeyRef.current = ''
            return
          }
          clearPendingPartial()
          const command = matchVoiceCommand(segment.text)
          if (command) {
            setDraft('')
            currentPartialKeyRef.current = ''
            void executeLiveCommand(command, run, token, segment.text)
            return
          }
          if (parseOpenIntent(segment.text)) {
            setDraft('')
            currentPartialKeyRef.current = ''
            void handleDynamicNavigation(segment.text, run, token, true)
            return
          }
          setDraft('')
          currentPartialKeyRef.current = ''
          liveFinalRef.current = joinSpeech(liveFinalRef.current, segment.text)
          applyComposer()
        },
        onError: (error) => {
          if (run === runIdRef.current && token === sessionSeqRef.current) failVoice(error, run)
        },
      })
      if (run !== runIdRef.current || token !== sessionSeqRef.current) {
        void session.cancel()
        return
      }
      sessionRef.current = session
      setProgress(undefined)
      updatePhase('recording')
    } catch (error) {
      if (run === runIdRef.current) failVoice(error, run)
    }
  }

  function onAudioChunk(run: number, token: number, samples: Float32Array, sampleRate: number) {
    if (run !== runIdRef.current || token !== sessionSeqRef.current) return
    const collect = collectRef.current
    if (!collect.active) return
    collect.chunks.push(samples)
    collect.total += samples.length
    collect.sampleRate = sampleRate
    if (collect.nextCheck === 0) collect.nextCheck = sampleRate * DETECT_STEPS[0][0]
    if (!collect.busy && collect.total >= collect.nextCheck) {
      collect.busy = true
      void detectCollected(run, token)
    }
  }

  async function detectCollected(run: number, token: number) {
    const collect = collectRef.current
    const pcm = concatChunks(collect.chunks, collect.total)
    const sampleRate = collect.sampleRate
    const step = DETECT_STEPS[Math.min(collect.stepIndex, DETECT_STEPS.length - 1)]
    let detected: Awaited<ReturnType<typeof detectLanguage>>
    try {
      detected = await detectLanguage(
        { samples: pcm, sampleRate },
        {
          languages: ['en', 'fa'],
          onProgress: (next) => {
            if (
              run === runIdRef.current &&
              collect.active &&
              detectProgressVisibleRef.current
            ) {
              setDetectProgress(next)
            }
          },
        },
      )
    } catch (error) {
      if (run !== runIdRef.current) return
      collect.busy = false
      collect.active = false
      collect.chunks = []
      collect.total = 0
      detectProgressVisibleRef.current = false
      setDetectProgress(undefined)
      showToast(voiceErrorMessage(error), 'warning')
      return
    }
    if (run !== runIdRef.current || token !== sessionSeqRef.current) return
    detectProgressVisibleRef.current = false
    collect.busy = false
    setDetectProgress(undefined)
    if (!collect.active) return
    if (detected?.language === 'en' && detected.confidence >= step[1]) {
      resetCollect()
      await switchToEnglish(run, token, pcm, sampleRate)
      return
    }
    if (!detected) {
      // No speech yet: keep the same checkpoint and retry shortly, up to 30 s.
      if (collect.total >= sampleRate * 30) {
        resetCollect()
        return
      }
      collect.nextCheck = collect.total + sampleRate * 1.5
      return
    }
    // Persian is the default; keep listening at the next checkpoint so a later
    // English sentence can still switch the decoder, or a low-confidence guess
    // can be confirmed with more audio.
    collect.stepIndex += 1
    const next = DETECT_STEPS[collect.stepIndex]
    if (!next) {
      resetCollect()
      return
    }
    collect.nextCheck = sampleRate * next[0]
  }

  async function switchToEnglish(
    run: number,
    token: number,
    pcm: Float32Array,
    sampleRate: number,
  ) {
    if (run !== runIdRef.current || token !== sessionSeqRef.current) return
    updatePhase('switching')
    setProgress(undefined)
    sessionSeqRef.current += 1
    const previous = sessionRef.current
    sessionRef.current = null
    if (previous) await previous.cancel().catch(() => {})
    if (run !== runIdRef.current) return
    try {
      const engine = await getEngine('en', run)
      if (run !== runIdRef.current || !engine) return
      const transcript = await engine.transcribe({ samples: pcm, sampleRate })
      if (run !== runIdRef.current) return
      const replayText = transcript.text.trim()
      const command = matchVoiceCommand(replayText)
      const openIntent = command ? null : parseOpenIntent(replayText)
      const dropWrongTranscript = () => {
        baseTextRef.current = ''
        liveFinalRef.current = ''
        resetPartialState()
        applyComposer()
      }
      if (command) {
        if (
          command.type === 'openApp' ||
          command.type === 'send' ||
          command.type === 'remove' ||
          command.type === 'removeAll'
        ) {
          dropWrongTranscript()
          const activeToken = sessionSeqRef.current
          await executeLiveCommand(command, run, activeToken, replayText)
          if (
            (command.type === 'remove' || command.type === 'removeAll') &&
            run === runIdRef.current
          ) {
            await startLiveSession(run, engine)
          }
          return
        }
        dropWrongTranscript()
        if (command.type === 'language' && command.language !== engineLanguageRef.current) {
          appendHotwordMessage(
            commandHotwordDetails(command, replayText, 'voice', {
              currentLanguage: engineLanguageRef.current,
            }),
          )
          await switchLanguageManual(command.language, run)
          return
        }
        if (command.type === 'toggleLanguage') {
          appendHotwordMessage(
            commandHotwordDetails(command, replayText, 'voice', {
              currentLanguage: engineLanguageRef.current,
            }),
          )
          const next = engineLanguageRef.current === 'fa' ? 'en' : 'fa'
          await switchLanguageManual(next, run)
          return
        }
        appendHotwordMessage(
          commandHotwordDetails(command, replayText, 'voice', {
            currentLanguage: engineLanguageRef.current,
          }),
        )
        setProgress(undefined)
        await startLiveSession(run, engine)
        return
      }
      if (openIntent) {
        dropWrongTranscript()
        const activeToken = sessionSeqRef.current
        await handleDynamicNavigation(replayText, run, activeToken, true)
        return
      }
      baseTextRef.current = transcript.text
      liveFinalRef.current = ''
      resetPartialState()
      applyComposer()
      setProgress(undefined)
      await startLiveSession(run, engine)
    } catch (error) {
      if (run === runIdRef.current) failVoice(error, run)
    }
  }

  async function stopRecording(run: number) {
    if (run !== runIdRef.current || phaseRef.current !== 'recording') return
    const session = sessionRef.current
    if (!session) {
      updatePhase('idle')
      return
    }
    resetCollect()
    clearPendingPartial()
    setDetectProgress(undefined)
    const seen = seenSegmentsRef.current
    sessionSeqRef.current += 1
    updatePhase('stopping')
    try {
      const transcript = await session.stop()
      if (run !== runIdRef.current) return
      let pendingSend = false
      let pendingPath: string | null = null
      let pendingAiText = ''
      for (const segment of transcript.segments) {
        if (seen.has(segment.id)) continue
        seen.add(segment.id)
        if (consumeSuppressedFinal(segment.text)) continue
        const command = matchVoiceCommand(segment.text)
        if (command) {
          appendHotwordMessage(
            commandHotwordDetails(command, segment.text, 'voice', {
              currentLanguage: engineLanguageRef.current,
            }),
          )
          commandSeenRef.current = true
          if (command.type === 'remove') removeLastDictatedWord()
          else if (command.type === 'removeAll') removeAllDictatedText()
          else if (command.type === 'send') pendingSend = true
          else if (command.type === 'openApp') pendingPath = `/${command.route}`
          continue
        }
        if (parseOpenIntent(segment.text)) {
          commandSeenRef.current = true
          const result = await resolveNavigationCached(segment.text)
          if (run !== runIdRef.current) return
          if (result.ok) {
            appendHotwordMessage(
              navigationHotwordDetails(
                segment.text,
                parseOpenIntent(segment.text)?.target ?? segment.text,
                result.path,
                'voice',
              ),
            )
            pendingPath = result.path
          } else {
            pendingAiText = joinSpeech(pendingAiText, segment.text)
          }
          continue
        }
        liveFinalRef.current = joinSpeech(liveFinalRef.current, segment.text)
      }
      resetPartialState()
      applyComposer()
      if (pendingSend) aui.composer.send()
      if (pendingPath) navigate(pendingPath)
      if (pendingAiText) {
        const existing = joinSpeech(
          joinSpeech(prefixRef.current, baseTextRef.current),
          liveFinalRef.current,
        )
        aui.composer.setText(joinSpeech(existing, pendingAiText), { origin: 'user' })
        aui.composer.send()
      }
    } catch (error) {
      if (run === runIdRef.current) showToast(voiceErrorMessage(error), 'danger')
    } finally {
      if (run === runIdRef.current) {
        sessionRef.current = null
        abortRef.current = null
        setProgress(undefined)
        setDetectProgress(undefined)
        updatePhase('idle')
      }
    }
  }

  async function startFlow() {
    const run = ++runIdRef.current
    prefixRef.current = aui.composer.getState().text
    resetSpeechRefs()
    resetCollect()
    resetPartialState()
    seenSegmentsRef.current = new Set()
    commandSeenRef.current = false
    navResultsRef.current = new Map()
    detectProgressVisibleRef.current = false
    setProgress(undefined)
    setDetectProgress(undefined)
    updatePhase('preparing')
    const cached = await areVoiceAssetsCached()
    if (run !== runIdRef.current) return
    detectProgressVisibleRef.current = !cached
    if (!cached) {
      updatePhase('confirming')
      const accepted = await requestConfirm({
        title: t('shell.ai.voice_download_title'),
        message: t(
          'shell.ai.voice_download_message',
          formatMegabytes(AI_VOICE_DOWNLOAD_BYTES),
        ),
        confirmLabel: t('shell.ai.voice_download_confirm'),
        cancelLabel: t('shell.ai.voice_cancel'),
      })
      if (run !== runIdRef.current) return
      if (!accepted) {
        updatePhase('idle')
        return
      }
    }
    updatePhase('loading')
    try {
      const engine = await getEngine(loadAiVoiceLanguage(), run)
      if (run !== runIdRef.current || !engine) return
      const collect = collectRef.current
      collect.active = true
      collect.chunks = []
      collect.total = 0
      collect.sampleRate = 0
      collect.nextCheck = 0
      collect.stepIndex = 0
      collect.busy = false
      await startLiveSession(run, engine)
    } catch (error) {
      if (run === runIdRef.current) failVoice(error, run)
    }
  }

  function handleToggle() {
    if (!supported) return
    const current = phaseRef.current
    if (current === 'idle') {
      void startFlow()
      return
    }
    if (current === 'recording') {
      void stopRecording(runIdRef.current)
      return
    }
    if (
      current === 'preparing' ||
      current === 'loading' ||
      current === 'switching'
    ) {
      cancelFlow()
    }
  }

  useEffect(() => {
    return () => {
      runIdRef.current += 1
      sessionSeqRef.current += 1
      clearPendingPartial()
      abortRef.current?.abort()
      const session = sessionRef.current
      if (session) void session.cancel()
      const engine = engineRef.current
      if (engine) void engine.dispose()
    }
  }, [])

  const listening = phase === 'recording'
  const spinning =
    phase === 'preparing' ||
    phase === 'loading' ||
    phase === 'switching' ||
    phase === 'stopping'

  function progressPercent(next: Progress | undefined): number | null {
    if (next?.phase !== 'download' || !next.total) return null
    return Math.min(100, Math.round((next.loaded / next.total) * 100))
  }

  const languageName =
    engineLanguageRef.current === 'fa'
      ? t('shell.ai.voice_language_fa')
      : t('shell.ai.voice_language_en')

  let status = ''
  if (!supported) {
    status = t('shell.ai.voice_unsupported')
  } else if (listening) {
    const percent = progressPercent(detectProgress)
    status = percent !== null
      ? t('shell.ai.voice_downloading', percent)
      : t('shell.ai.voice_listening_in', languageName)
  } else if (phase === 'loading') {
    const percent = progressPercent(progress)
    if (percent !== null) status = t('shell.ai.voice_downloading', percent)
    else if (progress) status = t('shell.ai.voice_initializing')
    else status = t('shell.ai.voice_loading')
  } else if (phase === 'switching') {
    const percent = progressPercent(progress)
    if (percent !== null) status = t('shell.ai.voice_downloading', percent)
    else if (progress) status = t('shell.ai.voice_initializing')
    else status = t('shell.ai.voice_switching')
  } else if (phase === 'stopping') {
    status = t('shell.ai.voice_transcribing')
  }

  const actionLabel = !supported
    ? t('shell.ai.voice_unsupported')
    : listening
      ? t('shell.ai.voice_stop')
      : spinning && phase !== 'stopping'
        ? t('shell.ai.voice_cancel')
        : t('shell.ai.voice_start')

  const active =
    phase !== 'idle' && phase !== 'preparing' && phase !== 'confirming'

  useEffect(() => {
    onStateChange?.({ active, listening, busy: spinning, status, draft })
  }, [active, listening, spinning, status, draft, onStateChange])

  return (
    <div className="kg-ai-voice">
      <button
        type="button"
        className={`kg-ai-attach-btn kg-ai-voice-btn${listening ? ' is-recording' : ''}`}
        aria-label={actionLabel}
        aria-pressed={listening}
        title={actionLabel}
        disabled={!supported || phase === 'stopping'}
        onClick={handleToggle}
      >
        {spinning ? (
          <Loader2 size={16} className="animate-spin" aria-hidden />
        ) : (
          <Mic size={16} aria-hidden />
        )}
      </button>
      {!supported && status ? (
        <span className="kg-ai-voice-status is-warning" title={status}>
          {status}
        </span>
      ) : null}
    </div>
  )
}
