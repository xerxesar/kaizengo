import { t } from '@/lib'
import { useIdentityState, selectOrg } from './state'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export function IdentityToolbar() {
  const identity = useIdentityState()
  const options = identity.orgs.map((o) => ({ value: o.id, label: o.name }))
  const selectedId = identity.selectedOrg?.id

  if (identity.orgs.length <= 1) {
    if (!identity.selectedOrg) return null
    return (
      <div className="mb-4 flex items-center gap-2 text-sm">
        <span className="text-[var(--kg-text-muted)]">{t('identity.stat.org')}</span>
        <span className="font-semibold text-[var(--kg-text)]">{identity.selectedOrg.name}</span>
      </div>
    )
  }

  return (
    <div className="mb-4 flex items-center gap-2">
      <span className="text-sm text-[var(--kg-text-muted)]">{t('identity.stat.org')}</span>
      <Select value={selectedId} onValueChange={(v) => selectOrg(v)}>
        <SelectTrigger className="w-auto min-w-[12rem]" aria-label={t('identity.stat.org')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
