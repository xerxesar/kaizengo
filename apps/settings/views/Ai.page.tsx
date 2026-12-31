import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, FormActions, navigateApp, t } from '@/lib'
import { KAppStatus } from '@/k'
import {
  fetchAiSettings,
  testAiSettings,
  updateAiSettings,
  type AiProviderOption,
  type AiSettings,
} from '../lib/graphql'

function providerName(provider: AiProviderOption): string {
  switch (provider.id) {
    case 'openai':
      return t('settings.ai.provider_openai')
    case 'openrouter':
      return t('settings.ai.provider_openrouter')
    case 'opencode-go':
      return t('settings.ai.provider_opencode_go')
    case 'custom':
      return t('settings.ai.provider_custom')
    default:
      return provider.label
  }
}

function ProviderSelect(props: {
  value: string
  providers: AiProviderOption[]
  onChange: (value: string) => void
}) {
  return (
    <Select value={props.value || undefined} onValueChange={props.onChange}>
      <SelectTrigger aria-label={t('settings.ai.provider')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.providers.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {providerName(p)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export default function AiSettingsPage() {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [provider, setProvider] = useState('openai')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [maxSteps, setMaxSteps] = useState('8')
  const [contextTokens, setContextTokens] = useState('48000')
  const [apiKey, setApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testMessage, setTestMessage] = useState('')
  const [testOk, setTestOk] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  function applySettings(next: AiSettings) {
    setSettings(next)
    setProvider(next.provider)
    setBaseUrl(next.baseUrl)
    setModel(next.model)
    setMaxSteps(String(next.maxSteps))
    setContextTokens(String(next.contextTokens))
    setApiKey('')
    setClearApiKey(false)
  }

  async function load() {
    setLoading(true)
    setError('')
    setSaved(false)
    try {
      const data = await fetchAiSettings()
      applySettings(data.aiSettings)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  function changeProvider(nextId: string) {
    setProvider(nextId)
    const next = settings?.providers.find((p) => p.id === nextId)
    if (!next) return
    setBaseUrl(next.defaultBaseUrl)
    setModel(next.defaultModel)
    setSaved(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!settings) return
    const steps = Number.parseInt(maxSteps, 10)
    if (!Number.isFinite(steps) || steps < 1 || steps > 20) {
      setError(t('settings.ai.max_steps_error'))
      return
    }
    const tokens = Number.parseInt(contextTokens, 10)
    if (!Number.isFinite(tokens) || tokens < 4000 || tokens > 500000) {
      setError(t('settings.ai.context_tokens_error'))
      return
    }
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const data = await updateAiSettings({
        provider,
        baseUrl,
        model,
        maxSteps: steps,
        contextTokens: tokens,
        apiKey: apiKey.trim() || undefined,
        clearApiKey,
      })
      applySettings(data.updateAiSettings)
      setSaved(true)
      window.dispatchEvent(new Event('kaizengo:ai-settings'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function runConnectionTest() {
    setTesting(true)
    setTestMessage('')
    setError('')
    try {
      const result = await testAiSettings()
      setTestOk(result.ok)
      setTestMessage(result.ok ? t('settings.ai.test_ok') : result.message)
    } catch (err) {
      setTestOk(false)
      setTestMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setTesting(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const activeProvider = settings?.providers.find((p) => p.id === provider)
  const defaultBaseUrl = activeProvider?.defaultBaseUrl ?? ''
  const defaultModel = activeProvider?.defaultModel ?? ''
  const keyConfigured = Boolean(settings?.hasApiKey)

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
          <div className="min-w-0 flex-1">{t('settings.ai.saved')}</div>
        </Alert>
      ) : null}
      {testMessage ? (
        <Alert variant={testOk ? 'success' : 'danger'}>
          <div className="min-w-0 flex-1">{testMessage}</div>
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
                {t('settings.ai.configured')}: {providerName(activeProvider ?? settings.providers[0])} ·{' '}
                <span className="font-mono">{settings.model}</span>
              </div>
            </Alert>
          ) : (
            <Alert variant="warning">
              <div className="min-w-0 flex-1">
                {t('settings.ai.not_configured')}
                {settings.missingReason ? ` ${settings.missingReason}` : ''}
              </div>
            </Alert>
          )}

          {settings.canEdit ? (
            <Card title={t('settings.ai.heading')}>
              <form className="flex max-w-xl flex-col gap-5" onSubmit={submit}>
                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.provider')}</Label>
                  <ProviderSelect
                    value={provider}
                    providers={settings.providers}
                    onChange={changeProvider}
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {t('settings.ai.provider_hint')}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.base_url')}</Label>
                  <Input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={defaultBaseUrl || t('settings.ai.base_url_placeholder')}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {defaultBaseUrl
                      ? t('settings.ai.base_url_hint', defaultBaseUrl)
                      : t('settings.ai.base_url_custom_hint')}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.model')}</Label>
                  <Input
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={defaultModel || t('settings.ai.model_placeholder')}
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {defaultModel
                      ? t('settings.ai.model_hint', defaultModel)
                      : t('settings.ai.model_custom_hint')}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.max_steps')}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={maxSteps}
                    onChange={(e) => setMaxSteps(e.target.value)}
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {t('settings.ai.max_steps_hint')}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.context_tokens')}</Label>
                  <Input
                    type="number"
                    min={4000}
                    max={500000}
                    step={1000}
                    value={contextTokens}
                    onChange={(e) => setContextTokens(e.target.value)}
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {t('settings.ai.context_tokens_hint')}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <Label>{t('settings.ai.api_key')}</Label>
                  <Input
                    type="password"
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value)
                      if (e.target.value) setClearApiKey(false)
                    }}
                    placeholder={
                      keyConfigured && !clearApiKey
                        ? t('settings.ai.api_key_keep', settings.apiKeyHint)
                        : t('settings.ai.api_key_placeholder')
                    }
                    disabled={clearApiKey}
                    autoComplete="new-password"
                    spellCheck={false}
                  />
                  <p className="text-xs text-[var(--kg-text-muted)]">
                    {clearApiKey
                      ? t('settings.ai.key_will_clear')
                      : keyConfigured
                        ? t('settings.ai.api_key_set', settings.apiKeyHint)
                        : t('settings.ai.api_key_missing')}
                  </p>
                  {keyConfigured ? (
                    <div className="flex items-center gap-2 pt-1">
                      {clearApiKey ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setClearApiKey(false)}
                        >
                          {t('settings.ai.keep_key')}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setClearApiKey(true)
                            setApiKey('')
                          }}
                        >
                          {t('settings.ai.clear_key')}
                        </Button>
                      )}
                    </div>
                  ) : null}
                </div>

                <FormActions>
                  <Button type="submit" disabled={saving || testing}>
                    {saving ? '…' : t('settings.ai.save')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={testing || saving}
                    onClick={() => void runConnectionTest()}
                  >
                    {testing ? t('settings.ai.testing') : t('settings.ai.test_connection')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => navigateApp('/app/ai')}
                  >
                    {t('settings.ai.open_assistant')}
                  </Button>
                </FormActions>
              </form>
              <p className="mt-4 text-xs text-[var(--kg-text-muted)]">
                {t('settings.ai.storage_note')}
              </p>
            </Card>
          ) : (
            <Alert variant="warning">
              <div className="min-w-0 flex-1">{t('settings.ai.admin_only')}</div>
            </Alert>
          )}
        </div>
      ) : null}

      <KAppStatus />
    </>
  )
}
