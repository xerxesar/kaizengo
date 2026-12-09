import { useEffect, useMemo, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableCombobox, type ComboboxOption } from '@/components/shell/SearchableCombobox'
import { t } from '@/lib'
import { formatAudience, parseAudience, type AudienceKind } from './audience'
import { LabelWithHint } from './Hint'

const KINDS: AudienceKind[] = ['role', 'user', 'path']

export function AudiencePicker({
  value,
  onChange,
  roles,
  users,
  hint,
  label,
}: {
  value: string
  onChange: (next: string) => void
  roles: ComboboxOption[]
  users: ComboboxOption[]
  hint?: string
  label: string
}) {
  const parsed = useMemo(() => parseAudience(value), [value])
  const [kind, setKind] = useState<AudienceKind>(parsed.kind)

  useEffect(() => {
    setKind(parsed.kind)
  }, [parsed.kind, value])

  function setKindAndValue(nextKind: AudienceKind, raw: string) {
    setKind(nextKind)
    onChange(formatAudience(nextKind, raw))
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
      <LabelWithHint label={label} hint={hint} />
      <div className="flex gap-2">
        <Select
          value={kind}
          onValueChange={(k) => {
            const next = k as AudienceKind
            setKind(next)
            if (next === parsed.kind) onChange(value)
            else onChange(formatAudience(next, ''))
          }}
        >
          <SelectTrigger className="h-9 w-[7.5rem] shrink-0 border border-[var(--kg-border)] px-2 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {t(`workflow.editor.audience_${k}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="min-w-0 flex-1">
          {kind === 'role' ? (
            <SearchableCombobox
              options={roles}
              value={parsed.kind === 'role' ? parsed.value : ''}
              onChange={(v) => setKindAndValue('role', v)}
              placeholder={t('workflow.editor.audience_role_ph')}
            />
          ) : null}
          {kind === 'user' ? (
            <SearchableCombobox
              options={users}
              value={parsed.kind === 'user' ? parsed.value : ''}
              onChange={(v) => setKindAndValue('user', v)}
              placeholder={t('workflow.editor.audience_user_ph')}
            />
          ) : null}
          {kind === 'path' ? (
            <Input
              value={parsed.kind === 'path' ? parsed.value : ''}
              onChange={(e) => setKindAndValue('path', e.target.value)}
              placeholder="$.input.assigneeId"
              className="h-9 text-xs"
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}