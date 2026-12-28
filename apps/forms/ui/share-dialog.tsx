import { useEffect, useState } from 'react'
import { Check, Copy, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { t } from '@/lib'
import { absoluteUrl, copyText } from './copy'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Relative share link (`shareLink`); empty when not generated yet. */
  shareLink: string
  shareExpiresAt?: string
  busy?: boolean
  onRegenerate: () => Promise<void> | void
}

/**
 * Share-link dialog used by the form designers: absolute link + copy button
 * (with copied feedback) and a regenerate action that invalidates the old link.
 */
export function ShareLinkDialog({ open, onOpenChange, shareLink, shareExpiresAt, busy, onRegenerate }: Props) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!shareLink) return
    if (await copyText(absoluteUrl(shareLink))) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('forms.designer.share_title')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm text-[var(--kg-text-muted)]">{t('forms.designer.share_hint')}</p>
          <div className="flex items-center gap-2">
            <Input value={shareLink ? absoluteUrl(shareLink) : ''} readOnly dir="ltr" className="font-mono text-xs" />
            <Button type="button" size="sm" disabled={!shareLink} onClick={() => void copy()} title={t('forms.designer.copy_link')}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? t('forms.designer.copied') : t('forms.designer.copy_link')}
            </Button>
          </div>
          {shareExpiresAt ? (
            <p className="text-xs text-[var(--kg-text-muted)]" dir="ltr">
              {shareExpiresAt}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void onRegenerate()}>
            <RefreshCw className="size-4" />
            {t('forms.designer.regenerate')}
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t('forms.designer.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
