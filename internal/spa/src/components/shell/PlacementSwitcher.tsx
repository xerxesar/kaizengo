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
import { recordLabel } from '@/lib/labels'
import {
  placementColor,
  usePlacement,
  type PlacementKind,
  type PlacementSelection,
} from '@/lib/placement'

function ColorDot({ color }: { color: string }) {
  return (
    <span
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-black/10"
      style={{ background: color }}
      aria-hidden="true"
    />
  )
}

function Picker({
  label,
  kind,
  current,
  options,
  onPick,
}: {
  label: string
  kind: PlacementKind
  current: string
  options: { id: string; name: string; code?: string | null; color?: string | null }[]
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  if (!options.length) return null
  const currentOption = options.find((o) => o.id === current)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="placement-picker gap-1" title={label}>
          <span className="placement-label text-[var(--kg-text-muted)]">{label}:</span>
          {currentOption ? <ColorDot color={placementColor(currentOption.color, kind)} /> : null}
          <span className="placement-value">
            {(currentOption
              ? recordLabel(currentOption as unknown as Record<string, unknown>)
              : '') || t('shell.placement.all')}
          </span>
          <ChevronDownIcon className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => onPick('')}>{t('shell.placement.all')}</DropdownMenuItem>
        {options.map((o) => (
          <DropdownMenuItem key={o.id} className="gap-2" onClick={() => onPick(o.id)}>
            <ColorDot color={placementColor(o.color, kind)} />
            {recordLabel(o as unknown as Record<string, unknown>)}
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
    <div className="placement-switcher flex items-center gap-1">
      <Picker
        label={t('shell.placement.company')}
        kind="company"
        current={sel.companyId}
        options={companies}
        onPick={(companyId) => setSelection({ ...sel, companyId, siteId: '', projectId: '' })}
      />
      <Picker
        label={t('shell.placement.site')}
        kind="site"
        current={sel.siteId}
        options={siteOptions}
        onPick={(siteId) => setSelection({ ...sel, siteId })}
      />
      <Picker
        label={t('shell.placement.project')}
        kind="project"
        current={sel.projectId}
        options={projectOptions}
        onPick={(projectId) => setSelection({ ...sel, projectId })}
      />
    </div>
  )
}
