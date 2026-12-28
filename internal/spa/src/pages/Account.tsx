import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, gqlFetch, t, useAuth } from '@/lib'

const MIN_PASSWORD_LENGTH = 8

type PasswordForm = {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

const EMPTY_FORM: PasswordForm = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}

export function AccountPage() {
  const { user } = useAuth()
  const [form, setForm] = useState<PasswordForm>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function updateField(field: keyof PasswordForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (form.newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(t('shell.account.password_too_short', MIN_PASSWORD_LENGTH))
      return
    }
    if (form.newPassword !== form.confirmPassword) {
      setError(t('shell.account.password_mismatch'))
      return
    }

    setSaving(true)
    try {
      await gqlFetch(
        `mutation ($currentPassword: String!, $newPassword: String!) {
          changePassword(currentPassword: $currentPassword, newPassword: $newPassword)
        }`,
        { currentPassword: form.currentPassword, newPassword: form.newPassword },
      )
      setForm(EMPTY_FORM)
      setNotice(t('shell.account.password_changed'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-[var(--kg-space-05)]">
      <Card title={t('shell.account.profile')}>
        <dl className="m-0 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
              {t('shell.account.name')}
            </dt>
            <dd className="m-0 text-sm text-[var(--kg-text)]">{user.name}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
              {t('shell.account.email')}
            </dt>
            <dd className="m-0 break-all text-sm text-[var(--kg-text)]">{user.email}</dd>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
              {t('shell.account.roles')}
            </dt>
            <dd className="m-0 flex flex-wrap gap-1">
              {user.roles.length > 0 ? (
                user.roles.map((role) => (
                  <Badge key={role} variant="info">
                    {role}
                  </Badge>
                ))
              ) : (
                <span className="text-sm text-[var(--kg-text-muted)]">{t('shell.account.no_roles')}</span>
              )}
            </dd>
          </div>
        </dl>
      </Card>

      <Card title={t('shell.account.password')}>
        <p className="m-0 mb-4 text-sm text-[var(--kg-text-secondary)]">
          {t('shell.account.password_desc')}
        </p>

        {error ? (
          <Alert variant="danger">
            <div className="min-w-0 flex-1">{error}</div>
          </Alert>
        ) : null}
        {notice ? (
          <Alert variant="success">
            <div className="min-w-0 flex-1">{notice}</div>
          </Alert>
        ) : null}

        <form className="flex flex-col gap-4" onSubmit={changePassword}>
          <div className="flex flex-col gap-1">
            <Label htmlFor="account-current-password">{t('shell.account.current_password')}</Label>
            <Input
              id="account-current-password"
              type="password"
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={(event) => updateField('currentPassword', event.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="account-new-password">{t('shell.account.new_password')}</Label>
            <Input
              id="account-new-password"
              type="password"
              autoComplete="new-password"
              value={form.newPassword}
              onChange={(event) => updateField('newPassword', event.target.value)}
              required
            />
            <p className="m-0 text-xs text-[var(--kg-text-muted)]">
              {t('shell.account.password_hint', MIN_PASSWORD_LENGTH)}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="account-confirm-password">{t('shell.account.confirm_password')}</Label>
            <Input
              id="account-confirm-password"
              type="password"
              autoComplete="new-password"
              value={form.confirmPassword}
              onChange={(event) => updateField('confirmPassword', event.target.value)}
              required
            />
          </div>
          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              disabled={
                saving || !form.currentPassword || !form.newPassword || !form.confirmPassword
              }
            >
              {saving ? t('shell.loading') : t('shell.account.submit')}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
