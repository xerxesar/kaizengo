import { useMemo } from 'react'
import { useAui } from '@assistant-ui/react'
import type {
  GenericThreadHistoryAdapter,
  MessageFormatAdapter,
  MessageFormatItem,
  MessageFormatRepository,
  RemoteThreadListAdapter,
  RuntimeAdapters,
  ThreadHistoryAdapter,
  ThreadMessage,
} from '@assistant-ui/react'
import type { UIMessage } from 'ai'
import { createAssistantStream } from 'assistant-stream'
import {
  compactSessionMessages,
  createAiSession,
  deleteAiSession,
  deriveSessionTitle,
  fetchAiSession,
  fetchAiSessions,
  updateAiSession,
  type AiSession,
} from './ai-sessions'
import { isHotwordMessage } from './ai-voice'

type AiThreadListAdapter = RemoteThreadListAdapter & {
  unstable_useAdapters: () => RuntimeAdapters
}

function textOfMessage(message: ThreadMessage): string {
  const content = (message as { content?: unknown }).content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    const p = part as { type?: unknown; text?: unknown }
    if (p.type === 'text' && typeof p.text === 'string') parts.push(p.text)
  }
  return parts.join(' ')
}

function deriveTitleFromThreadMessages(messages: readonly ThreadMessage[]): string {
  for (const message of messages) {
    if (message.role !== 'user' || isHotwordMessage(message)) continue
    const title = deriveSessionTitle(textOfMessage(message))
    if (title) return title
  }
  return ''
}

function toRepository(messages: UIMessage[]): MessageFormatRepository<UIMessage> {
  return {
    headId: messages.length ? messages[messages.length - 1].id : null,
    messages: messages.map((message, index) => ({
      parentId: index === 0 ? null : messages[index - 1].id,
      message,
    })),
  }
}

function createAiHistoryAdapter(
  aui: ReturnType<typeof useAui>,
  cache: Map<string, UIMessage[]>,
): ThreadHistoryAdapter {
  let pinnedRemoteId: string | undefined
  let queue: Promise<void> = Promise.resolve()

  const threadListItem = () => aui.threadListItem

  function currentRemoteId(): string | undefined {
    return pinnedRemoteId ?? threadListItem().getState().remoteId
  }

  async function ensureRemoteId(): Promise<string> {
    const existing = currentRemoteId()
    if (existing) return existing
    const initialized = await threadListItem().initialize()
    return initialized.remoteId
  }

  async function loadMessages(remoteId: string): Promise<UIMessage[]> {
    if (cache.has(remoteId)) return cache.get(remoteId) ?? []
    const session = await fetchAiSession(remoteId)
    cache.set(remoteId, session.messages)
    return session.messages
  }

  function enqueue(task: () => Promise<void>): Promise<void> {
    const run = queue.then(task, task)
    queue = run.catch(() => {})
    return run
  }

  function mutate(change: (messages: UIMessage[]) => UIMessage[]): Promise<void> {
    return enqueue(async () => {
      const remoteId = await ensureRemoteId()
      const current = await loadMessages(remoteId)
      const next = change(current)
      if (next === current) return
      const stored = compactSessionMessages(next)
      await updateAiSession(remoteId, { messages: stored })
      cache.set(remoteId, stored)
    })
  }

  function createGeneric(): GenericThreadHistoryAdapter<UIMessage> {
    return {
      async load() {
        const remoteId = currentRemoteId()
        if (!remoteId) return { messages: [] }
        try {
          return toRepository(await loadMessages(remoteId))
        } catch {
          return { messages: [] }
        }
      },
      pin() {
        pinnedRemoteId = threadListItem().getState().remoteId
      },
      append(entry: MessageFormatItem<UIMessage>) {
        return mutate((messages) => {
          const index = messages.findIndex((m) => m.id === entry.message.id)
          if (index >= 0) return messages.map((m, i) => (i === index ? entry.message : m))
          return [...messages, entry.message]
        })
      },
      update(entry: MessageFormatItem<UIMessage>) {
        return mutate((messages) => {
          const index = messages.findIndex((m) => m.id === entry.message.id)
          if (index >= 0) return messages.map((m, i) => (i === index ? entry.message : m))
          return [...messages, entry.message]
        })
      },
      delete(entries: MessageFormatItem<UIMessage>[]) {
        const ids = new Set(entries.map((e) => e.message.id))
        return mutate((messages) => {
          if (!messages.some((m) => ids.has(m.id))) return messages
          return messages.filter((m) => !ids.has(m.id))
        })
      },
    }
  }

  return {
    scopeId: 'kaizengo.ai.sessions',
    async load() {
      return { messages: [] }
    },
    async append() {},
    async update() {},
    async delete() {},
    withFormat<TMessage, TStorageFormat extends Record<string, unknown>>(
      _formatAdapter: MessageFormatAdapter<TMessage, TStorageFormat>,
    ): GenericThreadHistoryAdapter<TMessage> {
      return createGeneric() as unknown as GenericThreadHistoryAdapter<TMessage>
    },
  }
}

/** assistant-ui RemoteThreadListAdapter backed by the GraphQL ai app. */
export function createAiThreadListAdapter(): AiThreadListAdapter {
  const cache = new Map<string, UIMessage[]>()

  return {
    storeKey: 'kaizengo.ai.sessions',

    async list() {
      const sessions = await fetchAiSessions()
      const threads = sessions.map((session) => ({
        status: 'regular' as const,
        remoteId: session.id,
        title: session.title || undefined,
        lastMessageAt: session.updatedAt ? new Date(session.updatedAt) : undefined,
      }))
      return { threads }
    },

    async rename(remoteId, newTitle) {
      if (!remoteId) return
      await updateAiSession(remoteId, { title: newTitle })
    },

    async updateCustom() {},

    async archive() {},

    async unarchive() {},

    async delete(remoteId) {
      if (!remoteId) return
      cache.delete(remoteId)
      await deleteAiSession(remoteId)
    },

    async initialize(_threadId, options) {
      const title =
        typeof options?.custom?.title === 'string' ? options.custom.title : ''
      const session: AiSession = await createAiSession({ title, messages: [] })
      cache.set(session.id, [])
      return { remoteId: session.id }
    },

    async generateTitle(remoteId, messages) {
      const title = deriveTitleFromThreadMessages(messages)
      if (!title) return createAssistantStream(() => {})
      // assistant-ui's automatic title generation expects generateTitle to
      // persist the write itself before the returned stream completes; it does
      // not call adapter.rename() for automatic titles.
      if (remoteId) await updateAiSession(remoteId, { title })
      return createAssistantStream((controller) => {
        controller.appendText(title)
      })
    },

    async fetch(threadId) {
      const session = await fetchAiSession(threadId)
      cache.set(session.id, session.messages)
      return {
        status: 'regular',
        remoteId: session.id,
        title: session.title || undefined,
        lastMessageAt: session.updatedAt ? new Date(session.updatedAt) : undefined,
      }
    },

    unstable_useAdapters() {
      const aui = useAui()
      return useMemo(
        () => ({ history: createAiHistoryAdapter(aui, cache) }),
        [aui],
      )
    },
  }
}
