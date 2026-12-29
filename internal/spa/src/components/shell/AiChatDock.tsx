import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ActionBarPrimitive,
  AttachmentPrimitive,
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadListPrimitive,
  ThreadListItemPrimitive,
  ThreadPrimitive,
  useAuiEvent,
  useAuiState,
  useRemoteThreadListRuntime,
  type Attachment,
  type ReasoningMessagePartComponent,
  type TextMessagePartComponent,
  type ToolCallMessagePartProps,
} from '@assistant-ui/react'
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown'
import {
  AssistantChatTransport,
  useAISDKError,
  useChatRuntime,
  useThreadTokenUsage,
} from '@assistant-ui/ai-sdk'
import { lastAssistantMessageIsCompleteWithApprovalResponses } from 'ai'
import remarkGfm from 'remark-gfm'
import {
  ArrowLeft,
  Bot,
  ClipboardList,
  Copy,
  History,
  ImagePlus,
  Maximize2,
  Minimize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  Send,
  Sparkles,
  Square,
  Zap,
  Trash2,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { showToast } from '@/components/ui/toast'
import { t } from '@/lib'
import { loadAiMode, saveAiMode, type AiMode } from '@/lib/ai-mode'
import { fetchAiStatus, type AiStatus } from '@/lib/ai'
import {
  AI_PANEL_HEIGHT_MIN,
  AI_PANEL_WIDTH_MIN,
  loadAiPanelState,
  saveAiPanelSize,
  type AiDockPosition,
} from '@/lib/ai-panel'
import { useResolvedAiPageContext } from '@/lib/ai-page-context'
import {
  AI_MAX_IMAGES_PER_MESSAGE,
  aiImageAttachmentAdapter,
} from '@/lib/ai-attachments'
import { messageChangedData, refreshPageData } from '@/lib/ai-refresh'
import { compactSessionMessages } from '@/lib/ai-sessions'
import { createAiThreadListAdapter } from '@/lib/ai-threads'
import type { NavEntry } from '@/lib/nav'
import { placementHeaders } from '@/lib/placement-store'
import {
  AskUserToolUI,
  KnowledgeSearchToolUI,
  PlatformShellToolUI,
  ToolFallbackCard,
} from './AiPlatformToolUI'

type Props = {
  mode: 'page' | 'panel' | 'hidden'
  position: AiDockPosition
  onPositionChange: (position: AiDockPosition) => void
  /** Router path (without the /app basename) used to resolve page context. */
  contextPath: string
  apps: NavEntry[]
  onOpenFullPage: () => void
  onBackToPage: () => void
  onDockToPanel: () => void
  onClose: () => void
  onOpenSettings: () => void
}

function providerLabel(id: string | undefined): string {
  switch (id) {
    case 'openrouter':
      return 'OpenRouter'
    case 'opencode-go':
      return 'OpenCode Go'
    case 'openai':
      return 'OpenAI'
    case 'custom':
      return t('shell.ai.provider_custom')
    default:
      return id || ''
  }
}

const UserText: TextMessagePartComponent = ({ text }) => (
  <div className="kg-ai-user-text">{text}</div>
)

const AssistantText: TextMessagePartComponent = () => (
  <MarkdownTextPrimitive remarkPlugins={[remarkGfm]} className="kg-ai-markdown" defer />
)

const AssistantReasoning: ReasoningMessagePartComponent = ({ text }) => (
  <details className="kg-ai-reasoning">
    <summary>{t('shell.ai.reasoning')}</summary>
    <div className="kg-ai-reasoning-text">{text}</div>
  </details>
)

function TokenUsageIndicator() {
  const usage = useThreadTokenUsage()
  if (!usage?.totalTokens) return null
  return (
    <span className="kg-ai-usage">
      {t('shell.ai.tokens_used', usage.totalTokens.toLocaleString())}
    </span>
  )
}

function ModeToggle({
  mode,
  onChange,
}: {
  mode: AiMode
  onChange: (mode: AiMode) => void
}) {
  return (
    <div className="kg-ai-mode-toggle" role="group" aria-label={t('shell.ai.mode')}>
      <button
        type="button"
        className={`kg-ai-mode-btn${mode === 'plan' ? ' is-active' : ''}`}
        aria-pressed={mode === 'plan'}
        title={t('shell.ai.mode_plan')}
        onClick={() => onChange('plan')}
      >
        <ClipboardList size={13} aria-hidden />
        {t('shell.ai.mode_plan')}
      </button>
      <button
        type="button"
        className={`kg-ai-mode-btn${mode === 'action' ? ' is-active' : ''}`}
        aria-pressed={mode === 'action'}
        title={t('shell.ai.mode_action')}
        onClick={() => onChange('action')}
      >
        <Zap size={13} aria-hidden />
        {t('shell.ai.mode_action')}
      </button>
    </div>
  )
}

function imageSourceOf(attachment: Attachment): string {
  const part = attachment.content?.find((candidate) => candidate.type === 'image')
  if (!part || part.type !== 'image' || typeof part.image !== 'string') return ''
  return part.image
}

function UserAttachment({ attachment }: { attachment: Attachment }) {
  const src = imageSourceOf(attachment)
  if (!src) return null
  return (
    <img
      src={src}
      alt={attachment.name || t('shell.ai.image_attachment')}
      className="kg-ai-msg-image"
      loading="lazy"
    />
  )
}

function ComposerAttachmentPreview({ attachment }: { attachment: Attachment }) {
  const contentImage = imageSourceOf(attachment)
  const [objectUrl, setObjectUrl] = useState('')

  useEffect(() => {
    if (contentImage || !attachment.file) {
      setObjectUrl('')
      return
    }
    const url = URL.createObjectURL(attachment.file)
    setObjectUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [attachment.file, contentImage])

  const src = contentImage || objectUrl
  const error = attachment.status.type === 'incomplete' ? attachment.status.message ?? '' : ''

  return (
    <AttachmentPrimitive.Root className="kg-ai-attachment">
      {src ? (
        <img src={src} alt={attachment.name} className="kg-ai-attachment-thumb" />
      ) : (
        <span className="kg-ai-attachment-thumb kg-ai-attachment-placeholder" aria-hidden>
          <ImagePlus size={15} />
        </span>
      )}
      <span className="kg-ai-attachment-name">{attachment.name || t('shell.ai.image_attachment')}</span>
      {error ? <span className="kg-ai-attachment-error">{error}</span> : null}
      <AttachmentPrimitive.Remove
        className="kg-ai-attachment-remove"
        title={t('shell.ai.remove_attachment')}
        aria-label={t('shell.ai.remove_attachment')}
      >
        <X size={12} aria-hidden />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  )
}

function ComposerImageButton() {
  const count = useAuiState((s) => s.composer.attachments.length)
  return (
    <ComposerPrimitive.AddAttachment
      className="kg-ai-attach-btn"
      title={t('shell.ai.attach_image')}
      aria-label={t('shell.ai.attach_image')}
      disabled={count >= AI_MAX_IMAGES_PER_MESSAGE}
    >
      <ImagePlus size={16} aria-hidden />
    </ComposerPrimitive.AddAttachment>
  )
}

function AiErrorBanner() {
  const error = useAISDKError()
  if (!error) return null
  return (
    <Alert variant="danger" className="kg-ai-banner">
      <span className="min-w-0 flex-1 break-words">
        {error.message || t('shell.ai.error')}
      </span>
    </Alert>
  )
}

function AiThread({
  contextLabel,
  active,
  mode,
  onModeChange,
}: {
  contextLabel: string
  active: boolean
  mode: AiMode
  onModeChange: (mode: AiMode) => void
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useAuiEvent('composer.attachmentAddError', ({ message }) => {
    showToast(message, 'danger')
  })

  useEffect(() => {
    if (!active) return
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [active])

  return (
    <ThreadPrimitive.Root className="kg-ai-thread">
      <PlatformShellToolUI />
      <KnowledgeSearchToolUI />
      <AskUserToolUI />
      <AiErrorBanner />
      <ThreadPrimitive.Viewport className="kg-ai-viewport" turnAnchor="bottom">
        <div className="kg-ai-thread-inner">
          <AuiIf condition={(s) => s.thread.isEmpty}>
            <div className="kg-ai-welcome">
              <div className="kg-ai-welcome-icon" aria-hidden>
                <Sparkles size={24} />
              </div>
              <h2 className="kg-ai-welcome-title">{t('shell.ai.welcome_title')}</h2>
              <p className="kg-ai-welcome-desc">
                {t('shell.ai.welcome_desc', contextLabel)}
              </p>
              <div className="kg-ai-suggestions">
                {[
                  t('shell.ai.suggestion_page'),
                  t('shell.ai.suggestion_ops'),
                  t('shell.ai.suggestion_help'),
                ].map((prompt) => (
                  <ThreadPrimitive.Suggestion key={prompt} prompt={prompt} send asChild>
                    <button type="button" className="kg-ai-suggestion">
                      <Bot size={14} aria-hidden />
                      <span>{prompt}</span>
                    </button>
                  </ThreadPrimitive.Suggestion>
                ))}
              </div>
            </div>
          </AuiIf>

          <div className="kg-ai-messages" aria-live="polite" aria-atomic="false">
            <ThreadPrimitive.Messages>
              {({ message }) =>
                message.role === 'user' ? (
                  <MessagePrimitive.Root className="kg-ai-msg kg-ai-msg-user">
                    <div className="kg-ai-user-bubble">
                      <MessagePrimitive.Parts components={{ Text: UserText }} />
                      <div className="kg-ai-msg-attachments">
                        <MessagePrimitive.Attachments>
                          {({ attachment }) => <UserAttachment attachment={attachment} />}
                        </MessagePrimitive.Attachments>
                      </div>
                    </div>
                  </MessagePrimitive.Root>
                ) : (
                  <MessagePrimitive.Root className="kg-ai-msg kg-ai-msg-assistant">
                    <div className="kg-ai-assistant-avatar" aria-hidden>
                      <Bot size={16} />
                    </div>
                    <div className="kg-ai-assistant-body">
                      <div className="kg-ai-assistant-name">{t('shell.ai.name')}</div>
                      <MessagePrimitive.Parts
                        components={{
                          Text: AssistantText,
                          Reasoning: AssistantReasoning,
                          tools: { Fallback: ToolFallbackCard },
                        }}
                      />
                      <MessagePrimitive.Error>
                        <div className="kg-ai-msg-error">
                          <ErrorPrimitive.Message />
                        </div>
                      </MessagePrimitive.Error>
                      <ActionBarPrimitive.Root
                        hideWhenRunning
                        autohide="not-last"
                        className="kg-ai-actions"
                      >
                        <ActionBarPrimitive.Copy asChild>
                          <button
                            type="button"
                            className="kg-ai-action"
                            title={t('shell.ai.copy')}
                            aria-label={t('shell.ai.copy')}
                          >
                            <Copy size={13} aria-hidden />
                          </button>
                        </ActionBarPrimitive.Copy>
                      </ActionBarPrimitive.Root>
                    </div>
                  </MessagePrimitive.Root>
                )
              }
            </ThreadPrimitive.Messages>
          </div>
        </div>
      </ThreadPrimitive.Viewport>

      {mode === 'plan' ? (
        <div className="kg-ai-plan-bar" role="status">
          <span>{t('shell.ai.plan_mode_hint')}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => onModeChange('action')}>
            {t('shell.ai.switch_to_action')}
          </Button>
        </div>
      ) : null}

      <ComposerPrimitive.Root className="kg-ai-composer">
        <div className="kg-ai-composer-attachments">
          <ComposerPrimitive.Attachments>
            {({ attachment }) => <ComposerAttachmentPreview attachment={attachment} />}
          </ComposerPrimitive.Attachments>
        </div>
        <ComposerPrimitive.AttachmentDropzone className="kg-ai-composer-main">
          <ComposerPrimitive.Input
            ref={inputRef}
            className="kg-ai-input"
            placeholder={t('shell.ai.placeholder')}
            rows={1}
            submitMode="enter"
            spellCheck
          />
          <div className="kg-ai-composer-bar">
            <div className="kg-ai-composer-tools">
              <ComposerImageButton />
              <ModeToggle mode={mode} onChange={onModeChange} />
            </div>
            <div className="kg-ai-composer-send">
              <TokenUsageIndicator />
              <AuiIf condition={(s) => s.thread.isRunning}>
                <ComposerPrimitive.Cancel asChild>
                  <Button type="button" variant="ghost" size="sm" aria-label={t('shell.ai.stop')}>
                    <Square size={14} aria-hidden />
                    {t('shell.ai.stop')}
                  </Button>
                </ComposerPrimitive.Cancel>
              </AuiIf>
              <AuiIf condition={(s) => !s.thread.isRunning}>
                <ComposerPrimitive.Send asChild>
                  <Button type="button" size="sm" aria-label={t('shell.ai.send')}>
                    <Send size={14} aria-hidden />
                    {t('shell.ai.send')}
                  </Button>
                </ComposerPrimitive.Send>
              </AuiIf>
            </div>
          </div>
        </ComposerPrimitive.AttachmentDropzone>
      </ComposerPrimitive.Root>
    </ThreadPrimitive.Root>
  )
}

type AiStatusState =
  | { loading: true; data: null; error: '' }
  | { loading: false; data: AiStatus | null; error: string }

function useAiStatus(active: boolean): AiStatusState {
  const [state, setState] = useState<AiStatusState>({ loading: true, data: null, error: '' })

  useEffect(() => {
    if (!active) return
    let cancelled = false
    const load = () => {
      fetchAiStatus()
        .then((data) => {
          if (!cancelled) setState({ loading: false, data, error: '' })
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            setState({
              loading: false,
              data: null,
              error: e instanceof Error ? e.message : String(e),
            })
          }
        })
    }
    load()
    window.addEventListener('kaizengo:ai-settings', load)
    return () => {
      cancelled = true
      window.removeEventListener('kaizengo:ai-settings', load)
    }
  }, [active])

  return state
}

function AiStatusPanel({
  status,
  onOpenSettings,
}: {
  status: AiStatusState
  onOpenSettings: () => void
}) {
  if (status.loading) {
    return (
      <div className="kg-ai-frame">
        <div className="kg-ai-loading" role="status" aria-label={t('shell.ai.loading')}>
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      </div>
    )
  }
  if (status.error) {
    return (
      <div className="kg-ai-frame">
        <div className="kg-ai-setup">
          <Alert variant="danger">
            <div className="min-w-0 flex-1">{status.error}</div>
          </Alert>
        </div>
      </div>
    )
  }
  if (status.data && !status.data.configured) {
    return (
      <div className="kg-ai-frame">
        <div className="kg-ai-setup">
          <Alert variant="warning">
            <div className="min-w-0 flex-1">
              {t('shell.ai.not_configured')}
              {status.data.message ? ` ${status.data.message}` : ''}
            </div>
          </Alert>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="primary" size="sm" onClick={onOpenSettings}>
              {t('shell.ai.open_settings')}
            </Button>
          </div>
          <pre className="kg-ai-setup-code">{`KaizenGo_AI_PROVIDER=opencode-go
KaizenGo_AI_API_KEY=oc_sk_...
# or OpenRouter / OpenAI / any OpenAI-compatible server:
# KaizenGo_AI_PROVIDER=openrouter
# KaizenGo_AI_PROVIDER=custom
# KaizenGo_AI_BASE_URL=http://localhost:11434/v1`}</pre>
        </div>
      </div>
    )
  }
  return null
}

function ActiveThreadTitle() {
  const title = useAuiState((s) => s.optional.threadListItem?.title ?? '')
  return (
    <span className="kg-ai-session-current" title={title}>
      {title || t('shell.ai.new_chat')}
    </span>
  )
}

function SessionsSidebar({ onClose }: { onClose: () => void }) {
  const loading = useAuiState((s) => s.threads.isLoading)
  const threadIds = useAuiState((s) => s.threads.threadIds)

  return (
    <aside className="kg-ai-sessions" aria-label={t('shell.ai.sessions')}>
      <div className="kg-ai-sessions-head">
        <span>{t('shell.ai.sessions_title')}</span>
        <button
          type="button"
          className="kg-ai-dock-icon"
          aria-label={t('shell.ai.close_sessions')}
          title={t('shell.ai.close_sessions')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      <ThreadListPrimitive.Root className="kg-ai-sessions-list">
        {loading && threadIds.length === 0 ? (
          <div className="kg-ai-sessions-loading" role="status" aria-label={t('shell.ai.loading_sessions')}>
            <Progress indeterminate className="w-32 max-w-full" />
          </div>
        ) : threadIds.length === 0 ? (
          <div className="kg-ai-sessions-empty">{t('shell.ai.no_sessions')}</div>
        ) : null}
        <ThreadListPrimitive.Items>
          {() => (
            <ThreadListItemPrimitive.Root className="kg-ai-session-row">
              <ThreadListItemPrimitive.Trigger asChild>
                <button type="button" className="kg-ai-session-open" onClick={onClose}>
                  <ThreadListItemPrimitive.Title fallback={t('shell.ai.untitled')} />
                </button>
              </ThreadListItemPrimitive.Trigger>
              <ThreadListItemPrimitive.Delete asChild>
                <button
                  type="button"
                  className="kg-ai-session-delete"
                  title={t('shell.ai.delete_session')}
                  aria-label={t('shell.ai.delete_session')}
                  onClick={(event) => {
                    if (!window.confirm(t('shell.ai.confirm_delete_session'))) {
                      event.preventDefault()
                    }
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </ThreadListItemPrimitive.Delete>
            </ThreadListItemPrimitive.Root>
          )}
        </ThreadListPrimitive.Items>
      </ThreadListPrimitive.Root>
    </aside>
  )
}

function clampHeight(px: number): number {
  const max = typeof window !== 'undefined' ? Math.floor(window.innerHeight * 0.9) : 800
  return Math.max(AI_PANEL_HEIGHT_MIN, Math.min(max, Math.round(px)))
}

function clampWidth(px: number): number {
  const max =
    typeof window !== 'undefined'
      ? Math.max(AI_PANEL_WIDTH_MIN, Math.floor(window.innerWidth * 0.65))
      : 900
  return Math.max(AI_PANEL_WIDTH_MIN, Math.min(max, Math.round(px)))
}

export function AiChatDock({
  mode,
  position,
  onPositionChange,
  contextPath,
  apps,
  onOpenFullPage,
  onBackToPage,
  onDockToPanel,
  onClose,
  onOpenSettings,
}: Props) {
  const active = mode !== 'hidden'
  const status = useAiStatus(active)
  const { context, label } = useResolvedAiPageContext(contextPath, apps, active)

  const contextRef = useRef(context)
  contextRef.current = context
  const [aiMode, setAiMode] = useState<AiMode>(() => loadAiMode())
  const aiModeRef = useRef(aiMode)
  aiModeRef.current = aiMode
  function changeMode(next: AiMode) {
    setAiMode(next)
    saveAiMode(next)
  }

  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: '/api/ai/chat',
        credentials: 'include',
        headers: () => placementHeaders(),
        body: () => ({ pageContext: contextRef.current }),
        prepareSendMessagesRequest: (options) => ({
          body: {
            ...(options.body ?? {}),
            id: options.id,
            messages: compactSessionMessages(options.messages),
            trigger: options.trigger,
            messageId: options.messageId,
            mode: aiModeRef.current,
            metadata: options.requestMetadata,
          },
        }),
      }),
    [],
  )
  const adapter = useMemo(() => createAiThreadListAdapter(), [])
  const runtime = useRemoteThreadListRuntime({
    adapter,
    runtimeHook: () =>
      useChatRuntime({
        transport,
        adapters: { attachments: aiImageAttachmentAdapter },
        sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
        onFinish: ({ message }) => {
          if (messageChangedData(message)) refreshPageData()
        },
      }),
  })

  const initialPanel = useMemo(() => loadAiPanelState(), [])
  const reduceMotion = useReducedMotion()
  const [heightPx, setHeightPx] = useState(initialPanel.heightPx)
  const [widthPx, setWidthPx] = useState(initialPanel.widthPx)
  const [resizing, setResizing] = useState(false)
  const heightRef = useRef(heightPx)
  const widthRef = useRef(widthPx)
  heightRef.current = heightPx
  widthRef.current = widthPx
  const dragRef = useRef<{
    startX: number
    startY: number
    startH: number
    startW: number
    position: AiDockPosition
  } | null>(null)
  const [sessionsOpen, setSessionsOpen] = useState(false)

  function onResizePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (mode !== 'panel') return
    e.preventDefault()
    setResizing(true)
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startH: heightPx,
      startW: widthPx,
      position,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function onResizePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    const drag = dragRef.current
    if (drag.position === 'bottom') {
      const next = clampHeight(drag.startH + (drag.startY - e.clientY))
      heightRef.current = next
      setHeightPx(next)
      return
    }
    const delta = drag.position === 'right' ? drag.startX - e.clientX : e.clientX - drag.startX
    const next = clampWidth(drag.startW + delta)
    widthRef.current = next
    setWidthPx(next)
  }

  function onResizePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    dragRef.current = null
    setResizing(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    saveAiPanelSize({ heightPx: heightRef.current, widthPx: widthRef.current })
  }

  const providerText =
    status.data?.configured && status.data.model
      ? `${providerLabel(status.data.provider)} · ${status.data.model}`
      : ''
  const ready = !status.loading && !status.error && Boolean(status.data?.configured)
  const isPage = mode === 'page'
  const isPanel = mode === 'panel'
  const bottom = position === 'bottom'
  const dockAnimate = isPage
    ? { width: '100%', height: 'auto', opacity: 1 }
    : isPanel
      ? bottom
        ? { width: '100%', height: heightPx, opacity: 1 }
        : { width: widthPx, height: '100%', opacity: 1 }
      : bottom
        ? { width: '100%', height: 0, opacity: 0 }
        : { width: 0, height: '100%', opacity: 0 }
  const dockTransition =
    reduceMotion || resizing
      ? { duration: 0 }
      : { type: 'spring' as const, stiffness: 420, damping: 42, mass: 0.8 }
  const innerWidth = isPage || bottom ? '100%' : `min(${widthPx}px, 85vw)`
  const innerHeight = isPage ? '100%' : bottom ? `${heightPx}px` : '100%'

  return (
    <motion.section
      className={`kg-ai-dock kg-ai-dock-${mode}${
        mode === 'panel' ? ` kg-ai-dock-position-${position}` : ''
      }`}
      initial={false}
      animate={{
        ...dockAnimate,
        borderTopWidth: isPanel && bottom ? 2 : 0,
        borderLeftWidth: isPanel && !bottom && position === 'right' ? 2 : 0,
        borderRightWidth: isPanel && !bottom && position === 'left' ? 2 : 0,
      }}
      transition={dockTransition}
      style={
        {
          overflow: 'hidden',
          ...(mode === 'hidden' ? { pointerEvents: 'none' } : {}),
          ...(mode === 'panel'
            ? ({ ['--kg-ai-h']: `${heightPx}px`, ['--kg-ai-w']: `${widthPx}px` } as CSSProperties)
            : {}),
        }
      }
      aria-label={t('shell.ai.title')}
      aria-hidden={mode === 'hidden' || undefined}
      inert={mode === 'hidden' ? true : undefined}
    >
      <div className="kg-ai-dock-inner" style={{ width: innerWidth, height: innerHeight }}>
      {mode === 'panel' ? (
        <div
          className={`kg-ai-resize${
            position === 'bottom' ? '' : ` kg-ai-resize-side kg-ai-resize-${position}`
          }`}
          role="separator"
          aria-orientation={position === 'bottom' ? 'horizontal' : 'vertical'}
          aria-label={t('shell.ai.resize')}
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onResizePointerUp}
          onPointerCancel={onResizePointerUp}
        />
      ) : null}
      <header className={mode === 'page' ? 'kg-ai-head' : 'kg-ai-dock-bar'}>
        {mode === 'page' ? (
          <>
            <div className="kg-ai-head-main">
              <span className="kg-ai-head-icon" aria-hidden>
                <Sparkles size={16} />
              </span>
              <div className="kg-ai-head-text">
                <h1 className="kg-ai-title">{t('shell.ai.title')}</h1>
                <div className="kg-ai-context" title={context.path ?? ''}>
                  <span className="kg-ai-context-label">{t('shell.ai.context')}</span>
                  <span className="kg-ai-context-value">{label}</span>
                  {context.recordId ? (
                    <span className="kg-ai-context-meta">
                      {t('shell.ai.record')} {context.recordId}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="kg-ai-head-side">
              {providerText ? (
                <span className="kg-ai-model" title={status.data?.baseUrl}>
                  {providerText}
                </span>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={onDockToPanel}>
                <Minimize2 size={14} aria-hidden />
                {t('shell.ai.dock')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onBackToPage}>
                <ArrowLeft size={14} aria-hidden />
                {t('shell.ai.back')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <span className="kg-ai-dock-title">
              <Sparkles size={14} aria-hidden />
              {t('shell.ai.title')}
            </span>
            <span className="kg-ai-dock-context" title={context.path ?? ''}>
              {label}
            </span>
            {providerText ? (
              <span className="kg-ai-dock-model" title={status.data?.baseUrl}>
                {providerText}
              </span>
            ) : null}
            <div className="kg-ai-dock-positions" role="group" aria-label={t('shell.ai.position')}>
              {(['bottom', 'left', 'right'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  className={`kg-ai-dock-icon${position === pos ? ' is-active' : ''}`}
                  aria-pressed={position === pos}
                  title={t(`shell.ai.dock_${pos}`)}
                  aria-label={t(`shell.ai.dock_${pos}`)}
                  onClick={() => onPositionChange(pos)}
                >
                  {pos === 'bottom' ? (
                    <PanelBottom size={15} aria-hidden />
                  ) : pos === 'left' ? (
                    <PanelLeft size={15} aria-hidden />
                  ) : (
                    <PanelRight size={15} aria-hidden />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="kg-ai-dock-icon"
              title={t('shell.ai.full_page')}
              aria-label={t('shell.ai.full_page')}
              onClick={onOpenFullPage}
            >
              <Maximize2 size={16} />
            </button>
            <button
              type="button"
              className="kg-ai-dock-icon kg-ai-dock-close"
              title={t('shell.ai.close')}
              aria-label={t('shell.ai.close')}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </>
        )}
      </header>
      <div className="kg-ai-dock-content">
        <AssistantRuntimeProvider runtime={runtime}>
          {ready ? (
            <div className="kg-ai-layout">
              <AnimatePresence initial={false}>
                {sessionsOpen ? (
                  <motion.div
                    key="sessions"
                    className="min-h-0 shrink-0 overflow-hidden"
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: position === 'bottom' ? '14.5rem' : '11.5rem', opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                    }
                  >
                    <SessionsSidebar onClose={() => setSessionsOpen(false)} />
                  </motion.div>
                ) : null}
              </AnimatePresence>
              <div className="kg-ai-main">
                <div className="kg-ai-session-bar">
                  <button
                    type="button"
                    className={`kg-ai-sessions-toggle${sessionsOpen ? ' is-active' : ''}`}
                    aria-expanded={sessionsOpen}
                    onClick={() => setSessionsOpen((open) => !open)}
                  >
                    <History size={14} aria-hidden />
                    <span>{t('shell.ai.sessions')}</span>
                  </button>
                  <ActiveThreadTitle />
                  <ThreadListPrimitive.New asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSessionsOpen(false)}
                    >
                      <Plus size={14} aria-hidden />
                      {t('shell.ai.new_chat')}
                    </Button>
                  </ThreadListPrimitive.New>
                </div>
                <div className="kg-ai-frame">
                  <AiThread contextLabel={label} active={active} mode={aiMode} onModeChange={changeMode} />
                </div>
              </div>
            </div>
          ) : (
            <AiStatusPanel status={status} onOpenSettings={onOpenSettings} />
          )}
        </AssistantRuntimeProvider>
      </div>
      </div>
    </motion.section>
  )
}
