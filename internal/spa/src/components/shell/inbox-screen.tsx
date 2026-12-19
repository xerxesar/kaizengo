import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { KAppStatus, SpecLayout, SpecScreenOverridesProvider, useScreenRecordOptional } from '@/k'
import { markInboxAllRead, t, useInboxSelection, type InboxKind } from '@/lib'

function MarkAllReadButton({ kind }: { kind: InboxKind }) {
  const screenRecord = useScreenRecordOptional()
  const [busy, setBusy] = useState(false)

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        void markInboxAllRead(kind)
          .then(() => screenRecord?.notifyDataChanged())
          .finally(() => setBusy(false))
      }}
    >
      {t('shell.inbox.mark_all_read')}
    </Button>
  )
}

/** Mail or notifications menu screen with a mark-all-read control on the list. */
export function InboxMenuScreen({ kind }: { kind: InboxKind }) {
  const screenRecord = useScreenRecordOptional()
  const modelRef = kind === 'mail' ? 'home.mail' : 'home.notification'
  const formView = kind === 'mail' ? 'Mail.mail_form' : 'Notifications.notification_form'
  const [selected] = useInboxSelection(kind)

  useEffect(() => {
    if (!selected || !screenRecord) return
    screenRecord.openRecord(modelRef, selected, { view: formView, open: 'inline' })
  }, [selected, screenRecord, modelRef, formView])

  const overrides = useMemo(
    () => ({ list: { headerExtra: <MarkAllReadButton kind={kind} /> } }),
    [kind],
  )

  return (
    <>
      <SpecScreenOverridesProvider value={overrides}>
        <SpecLayout />
      </SpecScreenOverridesProvider>
      <KAppStatus />
    </>
  )
}