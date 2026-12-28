import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/lib'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Returns an error message, or '' when the import succeeded. */
  onImport: (text: string) => string
}

/** Paste or choose a JSON file (SurveyJS form JSON / KaizenGo forms export). */
export function JsonImportDialog({ open, onOpenChange, onImport }: Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [fileName, setFileName] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const close = (next: boolean) => {
    if (!next) {
      setText('')
      setError('')
      setFileName('')
    }
    onOpenChange(next)
  }

  const chooseFile = async (file: File | undefined) => {
    if (!file) return
    setFileName(file.name)
    setError('')
    try {
      setText(await file.text())
    } catch (e) {
      setError(e instanceof Error ? e.message : t('forms.json.import_failed'))
    }
  }

  const submit = () => {
    const message = onImport(text)
    if (message) {
      setError(message)
      return
    }
    close(false)
  }

  return (
    <Dialog open={open} onOpenChange={close} className="max-w-2xl">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('forms.json.import_title')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 px-5 py-4">
          <p className="text-sm text-[var(--kg-text-muted)]">{t('forms.json.import_hint')}</p>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                void chooseFile(file)
              }}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              {t('forms.json.choose_file')}
            </Button>
            {fileName ? (
              <span className="truncate text-xs text-[var(--kg-text-muted)]" dir="ltr">
                {fileName}
              </span>
            ) : null}
          </div>
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={12}
            dir="ltr"
            className="font-mono text-xs"
            placeholder='{ "pages": [ ... ] }'
          />
          {error ? (
            <p className="whitespace-pre-wrap text-sm text-[var(--kg-danger)]">{error}</p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            {t('forms.json.cancel')}
          </Button>
          <Button type="button" disabled={!text.trim()} onClick={submit}>
            {t('forms.json.import_action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
