import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Card, FormActions, t } from '@/lib'
import { KAppStatus } from '@/k'
import {
  fetchStorageSettings,
  testStorageSettings,
  updateStorageSettings,
  type StorageSettings,
  type StorageSettingsInput,
  type StorageTestResult,
} from '../lib/graphql'

function SecretField(props: {
  id: string
  label: string
  value: string
  configured: boolean
  hint: string
  placeholder: string
  onChange: (value: string) => void
  clear: boolean
  onClearChange: (clear: boolean) => void
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={props.id}>{props.label}</Label>
      <Input
        id={props.id}
        type="password"
        value={props.value}
        onChange={(e) => {
          props.onChange(e.target.value)
          if (e.target.value) props.onClearChange(false)
        }}
        placeholder={
          props.configured && !props.clear
            ? t('storage.settings.key_keep', props.hint)
            : props.placeholder
        }
        disabled={props.clear}
        autoComplete="new-password"
        spellCheck={false}
      />
      <p className="text-xs text-[var(--kg-text-muted)]">
        {props.clear
          ? t('storage.settings.key_will_clear')
          : props.configured
            ? t('storage.settings.key_set', props.hint)
            : t('storage.settings.key_missing')}
      </p>
      {props.configured ? (
        <div className="flex items-center gap-2 pt-1">
          {props.clear ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => props.onClearChange(false)}
            >
              {t('storage.settings.keep_key')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                props.onClearChange(true)
                props.onChange('')
              }}
            >
              {t('storage.settings.clear_key')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}

export default function StorageSettingsPage() {
  const [settings, setSettings] = useState<StorageSettings | null>(null)
  const [endpoint, setEndpoint] = useState('')
  const [region, setRegion] = useState('us-east-1')
  const [bucket, setBucket] = useState('kaizengo')
  const [keyPrefix, setKeyPrefix] = useState('')
  const [maxUploadMb, setMaxUploadMb] = useState('100')
  const [accessKey, setAccessKey] = useState('')
  const [secretKey, setSecretKey] = useState('')
  const [clearAccessKey, setClearAccessKey] = useState(false)
  const [clearSecretKey, setClearSecretKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [testResult, setTestResult] = useState<StorageTestResult | null>(null)

  function applySettings(next: StorageSettings) {
    setSettings(next)
    setEndpoint(next.endpoint)
    setRegion(next.region)
    setBucket(next.bucket)
    setKeyPrefix(next.keyPrefix)
    setMaxUploadMb(String(next.maxUploadMb))
    setAccessKey('')
    setSecretKey('')
    setClearAccessKey(false)
    setClearSecretKey(false)
    setTestResult(null)
  }

  function uploadLimit(): number | null {
    const upload = Number.parseInt(maxUploadMb, 10)
    if (!Number.isFinite(upload) || upload < 1 || upload > 10240) {
      setError(t('storage.settings.max_upload_error'))
      return null
    }
    return upload
  }

  function settingsInput(upload: number): StorageSettingsInput {
    return {
      endpoint,
      region,
      bucket,
      keyPrefix,
      maxUploadMb: upload,
      accessKey: accessKey.trim() || undefined,
      secretKey: secretKey.trim() || undefined,
      clearAccessKey,
      clearSecretKey,
    }
  }

  async function load() {
    setLoading(true)
    setError('')
    setSaved(false)
    try {
      const data = await fetchStorageSettings()
      applySettings(data.storageSettings)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!settings) return
    const upload = uploadLimit()
    if (upload === null) return
    setSaving(true)
    setError('')
    setSaved(false)
    setTestResult(null)
    try {
      const data = await updateStorageSettings(settingsInput(upload))
      applySettings(data.updateStorageSettings)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function testConnection() {
    if (!settings) return
    const upload = uploadLimit()
    if (upload === null) return
    setTesting(true)
    setError('')
    setTestResult(null)
    try {
      const data = await testStorageSettings(settingsInput(upload))
      setTestResult(data.testStorageSettings)
    } catch (err) {
      setTestResult({
        ok: false,
        bucketExists: false,
        error: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setTesting(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  return (
    <>
      {error ? (
        <Alert variant="danger">
          <div className="min-w-0 flex-1">{error}</div>
          <button
            type="button"
            className="shrink-0 text-current opacity-70 hover:opacity-100"
            aria-label="Dismiss"
            onClick={() => setError('')}
          >
            ×
          </button>
        </Alert>
      ) : null}
      {saved ? (
        <Alert variant="success">
          <div className="min-w-0 flex-1">{t('storage.settings.saved')}</div>
        </Alert>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : settings ? (
        <div className="flex max-w-2xl flex-col gap-5">
          {settings.configured ? (
            <Alert variant="success">
              <div className="min-w-0 flex-1">
                {t('storage.settings.configured')}: <span className="font-mono">{settings.bucket}</span>
              </div>
            </Alert>
          ) : (
            <Alert variant="warning">
              <div className="min-w-0 flex-1">
                {t('storage.settings.not_configured')}
                {settings.missingReason ? ` ${settings.missingReason}` : ''}
              </div>
            </Alert>
          )}

          <Card title={t('storage.settings.heading')}>
            <form className="flex max-w-xl flex-col gap-5" onSubmit={submit}>
              <div className="flex flex-col gap-1">
                <Label htmlFor="storage-endpoint">{t('storage.settings.endpoint')}</Label>
                <Input
                  id="storage-endpoint"
                  dir="ltr"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  placeholder="http://localhost:8333"
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="text-xs text-[var(--kg-text-muted)]">
                  {t('storage.settings.endpoint_hint')}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="storage-region">{t('storage.settings.region')}</Label>
                  <Input
                    id="storage-region"
                    dir="ltr"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="us-east-1"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="storage-bucket">{t('storage.settings.bucket')}</Label>
                  <Input
                    id="storage-bucket"
                    dir="ltr"
                    value={bucket}
                    onChange={(e) => setBucket(e.target.value)}
                    placeholder="kaizengo"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="storage-prefix">{t('storage.settings.prefix')}</Label>
                  <Input
                    id="storage-prefix"
                    dir="ltr"
                    value={keyPrefix}
                    onChange={(e) => setKeyPrefix(e.target.value)}
                    placeholder="optional/prefix"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="storage-max-upload">{t('storage.settings.max_upload')}</Label>
                  <Input
                    id="storage-max-upload"
                    type="number"
                    min={1}
                    max={10240}
                    value={maxUploadMb}
                    onChange={(e) => setMaxUploadMb(e.target.value)}
                  />
                </div>
              </div>

              <SecretField
                id="storage-access-key"
                label={t('storage.settings.access_key')}
                value={accessKey}
                configured={settings.hasAccessKey}
                hint={settings.accessKeyHint}
                placeholder={t('storage.settings.access_key_placeholder')}
                onChange={setAccessKey}
                clear={clearAccessKey}
                onClearChange={setClearAccessKey}
              />
              <SecretField
                id="storage-secret-key"
                label={t('storage.settings.secret_key')}
                value={secretKey}
                configured={settings.hasSecretKey}
                hint={settings.secretKeyHint}
                placeholder={t('storage.settings.secret_key_placeholder')}
                onChange={setSecretKey}
                clear={clearSecretKey}
                onClearChange={setClearSecretKey}
              />

              <FormActions>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving || testing}
                  onClick={() => void testConnection()}
                >
                  {testing ? t('storage.settings.testing') : t('storage.settings.test')}
                </Button>
                <Button type="submit" disabled={saving || testing}>
                  {saving ? '…' : t('storage.settings.save')}
                </Button>
              </FormActions>

              {testResult ? (
                <Alert variant={testResult.ok ? 'success' : 'danger'}>
                  <div className="min-w-0 flex-1">
                    {testResult.ok
                      ? testResult.bucketExists
                        ? t('storage.settings.test_ok')
                        : t(
                            'storage.settings.test_ok_missing_bucket',
                            bucket.trim() || settings.bucket,
                          )
                      : t('storage.settings.test_failed', testResult.error)}
                  </div>
                </Alert>
              ) : null}
            </form>
            <p className="mt-4 text-xs text-[var(--kg-text-muted)]">
              {t('storage.settings.storage_note')}
            </p>
          </Card>
        </div>
      ) : null}

      <KAppStatus />
    </>
  )
}
