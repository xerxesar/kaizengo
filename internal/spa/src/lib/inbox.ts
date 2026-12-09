import { useCallback, useEffect, useState } from 'react'
import { activateAppPath, menuPagePath, type NavClick, wantsNewTab } from './menu-route'
import { queueOpenRecord, withRecordParam } from './open-record'
import { gqlFetch } from './auth'

export type InboxKind = 'notification' | 'mail'

export type InboxRecordLink = {
  app?: string | null
  model?: string | null
  id: string
  label?: string | null
}

export type InboxNote = {
  id: string
  message: string
  status: string
  kind: string
  read: boolean
  createdAt?: string | null
  runId?: string | null
  stepKey?: string | null
  audience?: string | null
  links?: InboxRecordLink[] | null
}

export type InboxMail = {
  id: string
  subject: string
  body: string
  read: boolean
  createdAt?: string | null
  runId?: string | null
}

type InboxData = {
  workflowInbox: { notifications: InboxNote[]; mail: InboxMail[] }
}

type OpenRequest = { kind: InboxKind; id: string }

const listeners = new Set<() => void>()
let pendingOpen: OpenRequest | null = null

function notifyInbox() {
  for (const listener of listeners) listener()
}

export function subscribeInbox(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function consumeInboxOpen(kind: InboxKind): string {
  if (pendingOpen?.kind !== kind) return ''
  const id = pendingOpen.id
  pendingOpen = null
  return id
}

export function inboxItemHref(kind: InboxKind, id: string): string {
  const page = kind === 'mail' ? 'mail' : 'notifications'
  const model = kind === 'mail' ? 'home.mail' : 'home.notification'
  return withRecordParam(menuPagePath('home', page), model, id)
}

/** Open the Core notifications or mail screen with this row in a dialog. */
export function openInboxForm(kind: InboxKind, id: string, event?: NavClick) {
  void markInboxRead(kind, id)
  if (wantsNewTab(event)) {
    activateAppPath(inboxItemHref(kind, id), event)
    return
  }
  pendingOpen = { kind, id }
  window.dispatchEvent(new CustomEvent<OpenRequest>('kaizengo:inbox-open', { detail: pendingOpen }))
  queueOpenRecord(kind === 'mail' ? 'home.mail' : 'home.notification', id)
  activateAppPath(menuPagePath('home', kind === 'mail' ? 'mail' : 'notifications'), event)
}

if (typeof window !== 'undefined') {
  window.addEventListener('kaizengo:inbox-changed', () => notifyInbox())
}

export async function fetchInbox(): Promise<{ notes: InboxNote[]; mail: InboxMail[] }> {
  const data = await gqlFetch<InboxData>(`query {
    workflowInbox {
      notifications { id message status kind read createdAt runId stepKey audience links { app model id label } }
      mail { id subject body read createdAt runId }
    }
  }`)
  return {
    notes: data.workflowInbox.notifications ?? [],
    mail: data.workflowInbox.mail ?? [],
  }
}

export async function markInboxRead(kind: InboxKind, id: string) {
  await gqlFetch(
    `mutation ($kind: String!, $id: ID!) { workflowMarkRead(kind: $kind, id: $id) }`,
    { kind, id },
  )
  notifyInbox()
}

export async function markInboxAllRead(kind: InboxKind) {
  await gqlFetch(
    `mutation ($kind: String!) { workflowMarkAllRead(kind: $kind) }`,
    { kind },
  )
  notifyInbox()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('kaizengo:inbox-changed'))
  }
}

/** Signed-in user's notifications and mail. Refreshes when either surface marks an item read. */
export function useWorkflowInbox() {
  const [notes, setNotes] = useState<InboxNote[]>([])
  const [mail, setMail] = useState<InboxMail[]>([])
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await fetchInbox()
      setNotes(data.notes)
      setMail(data.mail)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setReady(true)
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 30000)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => subscribeInbox(() => void load()), [load])

  return { notes, mail, error, ready, load }
}

/** Record opened from Home, the bell, or a click on this screen's list. */
export function useInboxSelection(kind: InboxKind) {
  const [selected, setSelected] = useState(() => consumeInboxOpen(kind))

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenRequest>).detail
      if (detail?.kind !== kind || !detail.id) return
      consumeInboxOpen(kind)
      setSelected(detail.id)
    }
    window.addEventListener('kaizengo:inbox-open', onOpen)
    return () => window.removeEventListener('kaizengo:inbox-open', onOpen)
  }, [kind])

  return [selected, setSelected] as const
}
