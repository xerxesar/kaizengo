import { useRef, useState, type FormEvent } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { navigateApp, t, uploadStorageFile, type StorageFile, type StorageVisibility } from '@/lib'
import '../ui/widgets'

function parseMetadata(raw: string): Record<string, unknown> | undefined {
  const text = raw.trim()
  if (!text) return undefined
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalid metadata')
  }
  return parsed as Record<string, unknown>
}

export default function UploadFilePage() {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [app, setApp] = useState('storage')
  const [visibility, setVisibility] = useState<StorageVisibility>('private')
  const [metadataText, setMetadataText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uploaded, setUploaded] = useState<StorageFile | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!file) {
      setError(t('storage.upload.file_required'))
      return
    }
    let metadata: Record<string, unknown> | undefined
    try {
      metadata = parseMetadata(metadataText)
    } catch {
      setError(t('storage.upload.invalid_metadata'))
      return
    }
    setBusy(true)
    setError('')
    setUploaded(null)
    try {
      const result = await uploadStorageFile(file, {
        app: app.trim() || 'storage',
        visibility,
        metadata,
      })
      setUploaded(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('storage.upload.failed'))
    } finally {
      setBusy(false)
    }
  }

  const isImage = uploaded ? String(uploaded.mimeType || '').startsWith('image/') : false

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Panel>
        <PanelHeader>
          <h1 className="text-sm font-semibold text-[var(--kg-text)]">{t('storage.upload.title')}</h1>
        </PanelHeader>
        <PanelBody>
          <p className="text-sm text-[var(--kg-text-muted)]">{t('storage.upload.subtitle')}</p>
          <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="storage-upload-file">{t('storage.upload.choose')}</Label>
              <input
                id="storage-upload-file"
                ref={fileRef}
                type="file"
                className="sr-only"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null)
                  setUploaded(null)
                  setError('')
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
                  <Upload className="size-4" aria-hidden />
                  {t('storage.upload.choose')}
                </Button>
                <span className="min-w-0 truncate text-sm text-[var(--kg-text-muted)]">
                  {file ? `${t('storage.upload.selected')}: ${file.name}` : '—'}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="storage-upload-app">{t('storage.upload.app')}</Label>
                <Input
                  id="storage-upload-app"
                  value={app}
                  onChange={(event) => setApp(event.target.value)}
                  placeholder="storage"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="storage-upload-visibility">{t('storage.upload.visibility')}</Label>
                <select
                  id="storage-upload-visibility"
                  className="kg-control h-10 w-full px-3 text-sm"
                  value={visibility}
                  onChange={(event) => setVisibility(event.target.value === 'public' ? 'public' : 'private')}
                >
                  <option value="private">{t('storage.upload.visibility.private')}</option>
                  <option value="public">{t('storage.upload.visibility.public')}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="storage-upload-metadata">{t('storage.upload.metadata')}</Label>
              <Textarea
                id="storage-upload-metadata"
                rows={3}
                value={metadataText}
                onChange={(event) => setMetadataText(event.target.value)}
                placeholder='{"source":"upload"}'
                dir="ltr"
              />
            </div>

            {error ? <p className="text-sm text-[var(--kg-danger)]">{error}</p> : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={busy || !file}>
                {busy ? t('storage.upload.uploading') : t('storage.upload.submit')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => navigateApp('/app/storage/files')}
              >
                {t('storage.upload.open_list')}
              </Button>
            </div>
          </form>
        </PanelBody>
      </Panel>

      {uploaded ? (
        <Panel>
          <PanelHeader>
            <span className="text-sm font-semibold text-[var(--kg-text)]">
              {t('storage.upload.success')}
            </span>
          </PanelHeader>
          <PanelBody>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
              {isImage ? (
                <img
                  src={uploaded.url}
                  alt={uploaded.name}
                  className="max-h-56 w-full rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] object-contain sm:w-56"
                />
              ) : null}
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium text-[var(--kg-text)]">{uploaded.name}</p>
                <p className="text-xs text-[var(--kg-text-muted)]">
                  {uploaded.app} · {uploaded.mimeType} · {uploaded.visibility}
                </p>
                <p className="mt-1 break-all text-xs text-[var(--kg-text-muted)]">{uploaded.url}</p>
                {uploaded.publicUrl ? (
                  <p className="break-all text-xs text-[var(--kg-text-muted)]">{uploaded.publicUrl}</p>
                ) : null}
              </div>
            </div>
          </PanelBody>
        </Panel>
      ) : null}
    </div>
  )
}
