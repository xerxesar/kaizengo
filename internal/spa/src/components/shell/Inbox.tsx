import { useState } from 'react'
import { Bell } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import {
  cn,
  enumBadgeVariant,
  inboxItemHref,
  isPlainLeftClick,
  markInboxRead,
  openInboxForm,
  t,
  titleCase,
  useWorkflowInbox,
} from '@/lib'
import { contextLinkLabel, openContextRecord } from '@/lib/open-context-record'

/** Shell notification center and mailbox for the signed-in user. */
export function Inbox() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'notifications' | 'mail'>('notifications')
  const { notes, mail, error, load } = useWorkflowInbox()

  const unread = notes.filter((n) => !n.read).length + mail.filter((m) => !m.read).length
  const items = tab === 'mail' ? mail : notes

  return (
    <DropdownMenu open={open} onOpenChange={(next) => { setOpen(next); if (next) void load() }}>
      <DropdownMenuTrigger
        className="shell-tool relative"
        title={t('shell.inbox.open')}
        aria-label={t('shell.inbox.open')}
      >
        <Bell size={16} />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-[var(--kg-radius-pill)] bg-[var(--kg-danger)] px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[min(24rem,calc(100vw-1rem))] p-0" align="end">
        <div className="flex border-b border-[var(--kg-border)]">
          <TabButton active={tab === 'notifications'} onClick={() => setTab('notifications')}>
            {t('shell.inbox.notifications')}
          </TabButton>
          <TabButton active={tab === 'mail'} onClick={() => setTab('mail')}>
            {t('shell.inbox.mail')}
          </TabButton>
        </div>
        <div className="max-h-96 overflow-y-auto">
          {error ? <p className="px-3 py-2 text-sm text-[var(--kg-danger)]">{error}</p> : null}
          {!items.length ? (
            <p className="px-3 py-6 text-sm text-[var(--kg-text-muted)]">{t('shell.inbox.empty')}</p>
          ) : tab === 'mail' ? (
            mail.map((item) => (
              <a
                key={item.id}
                href={inboxItemHref('mail', item.id)}
                className={cn(
                  'block w-full border-b border-[var(--kg-border)] px-3 py-2 text-left no-underline last:border-b-0 hover:bg-[var(--kg-surface-hover)]',
                  !item.read && 'bg-[var(--kg-primary-subtle)]',
                )}
                onClick={(e) => {
                  setOpen(false)
                  if (!isPlainLeftClick(e)) {
                    void markInboxRead('mail', item.id)
                    return
                  }
                  e.preventDefault()
                  openInboxForm('mail', item.id)
                }}
              >
                <div className="text-sm font-medium text-[var(--kg-text)]">{item.subject}</div>
                <div className="text-xs text-[var(--kg-text-muted)]">{item.body}</div>
              </a>
            ))
          ) : (
            notes.map((item) => (
              <a
                key={item.id}
                href={inboxItemHref('notification', item.id)}
                className={cn(
                  'block w-full border-b border-[var(--kg-border)] px-3 py-2 text-left no-underline last:border-b-0 hover:bg-[var(--kg-surface-hover)]',
                  !item.read && 'bg-[var(--kg-primary-subtle)]',
                )}
                onClick={(e) => {
                  setOpen(false)
                  if (!isPlainLeftClick(e)) {
                    void markInboxRead('notification', item.id)
                    return
                  }
                  e.preventDefault()
                  openInboxForm('notification', item.id)
                }}
              >
                <div className="text-sm text-[var(--kg-text)]">{item.message}</div>
                {item.links?.length ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.links.map((link) => (
                      <Button
                        key={`${link.app}.${link.model}:${link.id}`}
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          openContextRecord(link)
                        }}
                      >
                        {contextLinkLabel(link)}
                      </Button>
                    ))}
                  </div>
                ) : null}
                <Badge variant={enumBadgeVariant(item.status || 'normal')} className="mt-1">
                  {titleCase(item.status || 'normal')}
                </Badge>
              </a>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: string
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn('flex-1 rounded-none', active && 'bg-[var(--kg-surface-muted)]')}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
