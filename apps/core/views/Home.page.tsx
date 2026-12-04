import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { KAppStatus, KStat, SpecLayout } from '@/k'
import { getCurrentUser, menuPagePath, navigateApp, t, useWorkflowInbox } from '@/lib'

const helpKeys = {
  welcome: 'kg.help.shell.welcome',
  started: 'kg.help.shell.get_started',
} as const

export default function Home() {
  const currentUser = getCurrentUser()
  const { notes, mail } = useWorkflowInbox()
  const unreadNotes = notes.filter((item) => !item.read).length
  const unreadMail = mail.filter((item) => !item.read).length

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <KStat
          label={t('shell.inbox.notifications')}
          value={unreadNotes}
          hint={t('shell.inbox.unread')}
          href={menuPagePath('core', 'notifications')}
          onClick={(event) => {
            event.preventDefault()
            navigateApp(menuPagePath('core', 'notifications'))
          }}
        />
        <KStat
          label={t('shell.inbox.mail')}
          value={unreadMail}
          hint={t('shell.inbox.unread')}
          href={menuPagePath('core', 'mail')}
          onClick={(event) => {
            event.preventDefault()
            navigateApp(menuPagePath('core', 'mail'))
          }}
        />
      </div>
      <div className="mb-4 flex flex-col gap-3">
        <HelpBanner storageKey={helpKeys.welcome} title={t('shell.welcome', currentUser.name)}>
          {t('shell.signed_in', currentUser.email)}
        </HelpBanner>
        <HelpBanner storageKey={helpKeys.started} title={t('shell.get_started')}>
          {t('shell.get_started_hint')}
        </HelpBanner>
      </div>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}

function HelpBanner({
  storageKey,
  title,
  children,
}: {
  storageKey: string
  title: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== '1'
    } catch {
      return true
    }
  })
  if (!open) return null
  return (
    <div className="flex items-start gap-3 border border-[var(--kg-warning)] bg-[var(--kg-warning-bg)] px-4 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[var(--kg-warning)]">{title}</p>
        <p className="mt-1 text-[var(--kg-text)]">{children}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0 text-[var(--kg-warning)] hover:bg-[var(--kg-warning)]/10"
        aria-label={t('shell.dismiss')}
        onClick={() => {
          try {
            localStorage.setItem(storageKey, '1')
          } catch {
            /* ignore private-mode storage failures */
          }
          setOpen(false)
        }}
      >
        ×
      </Button>
    </div>
  )
}
