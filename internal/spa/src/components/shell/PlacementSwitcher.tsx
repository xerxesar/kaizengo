import { useState } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { t } from '@/lib'
import { usePlacement, type PlacementSelection } from '@/lib/placement'

function Picker({
  label,
  current,
  options,
  onPick,
}: {
  label: string
  current: string
  options: { id: string; name: string }[]
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  if (!options.length) return null
  const currentName = options.find((o) => o.id === current)?.name
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1" title={label}>
          <span className="text-[var(--kg-text-muted)]">{label}:</span>
          <span>{currentName || t('shell.placement.all')}</span>
          <ChevronDownIcon className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => onPick('')}>{t('shell.placement.all')}</DropdownMenuItem>
        {options.map((o) => (
          <DropdownMenuItem key={o.id} onClick={() => onPick(o.id)}>
            {o.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Top-navbar company / site / project switcher (cascading by company). */
export function PlacementSwitcher() {
  const { companies, sites, projects, selection, setSelection } = usePlacement()
  const sel: PlacementSelection = selection

  const siteOptions = sites.filter((s) => !sel.companyId || !s.companyId || s.companyId === sel.companyId)
  const projectOptions = projects.filter((p) => !sel.companyId || !p.companyId || p.companyId === sel.companyId)

  return (
    <div className="flex items-center gap-1">
      <Picker
        label={t('shell.placement.company')}
        current={sel.companyId}
        options={companies}
        onPick={(companyId) => setSelection({ ...sel, companyId, siteId: '', projectId: '' })}
      />
      <Picker
        label={t('shell.placement.site')}
        current={sel.siteId}
        options={siteOptions}
        onPick={(siteId) => setSelection({ ...sel, siteId })}
      />
      <Picker
        label={t('shell.placement.project')}
        current={sel.projectId}
        options={projectOptions}
        onPick={(projectId) => setSelection({ ...sel, projectId })}
      />
    </div>
  )
}
