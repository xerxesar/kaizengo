import type { UIMessage } from 'ai'
import { placementHeaders } from './placement-store'

export type AiSessionSummary = {
  id: string
  title: string
  messageCount: number
  createdAt: string
  updatedAt: string
}

export type AiSession = AiSessionSummary & {
  messages: UIMessage[]
}

type GqlSessionRecord = {
  id: string
  title?: string | null
  messages?: string | null
  messageCount?: number | null
  createdAt?: string | null
  updatedAt?: string | null
}

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...placementHeaders() },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(
      body.errors.map((e: { message?: string }) => e?.message?.trim() || 'GraphQL error').join(', '),
    )
  }
  return body.data as T
}

export function parseSessionMessages(raw: unknown): UIMessage[] {
  if (Array.isArray(raw)) return raw as UIMessage[]
  if (typeof raw !== 'string') return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (Array.isArray(parsed)) return parsed as UIMessage[]
    if (typeof parsed === 'string') return parseSessionMessages(parsed)
    return []
  } catch {
    return []
  }
}

function normalizeSummary(rec: GqlSessionRecord): AiSessionSummary {
  return {
    id: rec.id,
    title: (rec.title ?? '').trim(),
    messageCount: typeof rec.messageCount === 'number' ? rec.messageCount : 0,
    createdAt: rec.createdAt ?? '',
    updatedAt: rec.updatedAt ?? '',
  }
}

function normalizeSession(rec: GqlSessionRecord): AiSession {
  const messages = parseSessionMessages(rec.messages)
  return {
    ...normalizeSummary(rec),
    messages,
  }
}

const OMITTED_IMAGE_MARKER = '[Earlier image omitted]'
const KEPT_IMAGE_MESSAGES = 2

function isImageAttachmentPart(part: unknown): boolean {
  if (!part || typeof part !== 'object') return false
  const value = part as { type?: unknown; mediaType?: unknown; url?: unknown }
  if (value.type !== 'file' && value.type !== 'image') return false
  if (typeof value.mediaType === 'string' && value.mediaType.startsWith('image/')) return true
  return typeof value.url === 'string' && value.url.startsWith('data:image/')
}

/**
 * Replaces base64 image attachments outside the most recent user messages with
 * a text placeholder. Keeps stored sessions small and avoids re-uploading old
 * images on every request; the in-memory UI keeps the original attachments.
 */
export function compactSessionMessages(messages: UIMessage[]): UIMessage[] {
  let remainingImages = KEPT_IMAGE_MESSAGES
  let changed = false
  const out = new Array<UIMessage>(messages.length)

  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (!message || message.role !== 'user' || !Array.isArray(message.parts)) {
      out[i] = message
      continue
    }
    if (!message.parts.some(isImageAttachmentPart)) {
      out[i] = message
      continue
    }
    if (remainingImages > 0) {
      remainingImages--
      out[i] = message
      continue
    }

    let replaced = false
    const parts: UIMessage['parts'] = []
    for (const part of message.parts) {
      if (!isImageAttachmentPart(part)) {
        parts.push(part)
        continue
      }
      if (replaced) continue
      replaced = true
      parts.push({ type: 'text', text: OMITTED_IMAGE_MARKER })
    }
    out[i] = { ...message, parts } as UIMessage
    changed = true
  }

  return changed ? out : messages
}

export async function fetchAiSessions(): Promise<AiSessionSummary[]> {
  const data = await gql<{ aiSessions: GqlSessionRecord[] }>(
    `query {
      aiSessions(orderBy: ["updatedAt:desc"], pageSize: 100) {
        id title messageCount createdAt updatedAt
      }
    }`,
  )
  return (data.aiSessions ?? []).map(normalizeSummary)
}

export async function fetchAiSession(id: string): Promise<AiSession> {
  const data = await gql<{ aiSession: GqlSessionRecord | null }>(
    `query ($id: ID!) {
      aiSession(id: $id) { id title messages messageCount createdAt updatedAt }
    }`,
    { id },
  )
  if (!data.aiSession) throw new Error('AI session not found')
  return normalizeSession(data.aiSession)
}

export async function createAiSession(input: {
  title?: string
  messages?: UIMessage[]
} = {}): Promise<AiSession> {
  const messages = input.messages ?? []
  const data = await gql<{ aiCreateSession: GqlSessionRecord }>(
    `mutation ($title: String, $messages: String, $messageCount: Int) {
      aiCreateSession(title: $title, messages: $messages, messageCount: $messageCount) {
        id title messages messageCount createdAt updatedAt
      }
    }`,
    {
      title: input.title ?? '',
      messages: JSON.stringify(messages),
      messageCount: messages.length,
    },
  )
  return normalizeSession(data.aiCreateSession)
}

export async function updateAiSession(
  id: string,
  patch: { title?: string; messages?: UIMessage[] },
): Promise<AiSession> {
  const messages = patch.messages
  const data = await gql<{ aiUpdateSession: GqlSessionRecord }>(
    `mutation ($id: ID!, $title: String, $messages: String, $messageCount: Int) {
      aiUpdateSession(id: $id, title: $title, messages: $messages, messageCount: $messageCount) {
        id title messages messageCount createdAt updatedAt
      }
    }`,
    {
      id,
      title: patch.title ?? null,
      messages: messages ? JSON.stringify(messages) : null,
      messageCount: messages ? messages.length : null,
    },
  )
  return normalizeSession(data.aiUpdateSession)
}

export async function deleteAiSession(id: string): Promise<void> {
  await gql<{ aiDeleteSession: boolean }>(
    `mutation ($id: ID!) { aiDeleteSession(id: $id) }`,
    { id },
  )
}

export function deriveSessionTitle(rawText: string): string {
  const text = rawText.replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return text.length > 80 ? `${text.slice(0, 80).trimEnd()}…` : text
}
