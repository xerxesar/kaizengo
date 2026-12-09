import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ConfirmRequest } from '@/lib/confirm'

const REQUEST = 'kg:confirm-request'
const RESULT = 'kg:confirm-result'

export function ConfirmHost() {
  const [open, setOpen] = useState(false)
  const [req, setReq] = useState<ConfirmRequest | null>(null)

  useEffect(() => {
    function onRequest(event: Event) {
      const detail = (event as CustomEvent<ConfirmRequest>).detail
      if (!detail) return
      setReq(detail)
      setOpen(true)
    }
    window.addEventListener(REQUEST, onRequest)
    return () => window.removeEventListener(REQUEST, onRequest)
  }, [])

  function finish(accepted: boolean) {
    setOpen(false)
    window.dispatchEvent(new CustomEvent(RESULT, { detail: { accepted } }))
    setReq(null)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && finish(false)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{req?.title ?? ''}</DialogTitle>
        </DialogHeader>
        <p className="px-5 py-3 text-sm text-[var(--kg-text-secondary)]">{req?.message}</p>
        <DialogFooter>
          <Button type="button" variant="secondary" size="sm" onClick={() => finish(false)}>
            {req?.cancelLabel ?? 'Cancel'}
          </Button>
          <Button
            type="button"
            variant={req?.destructive ? 'danger' : 'primary'}
            size="sm"
            onClick={() => finish(true)}
          >
            {req?.confirmLabel ?? 'OK'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}