import { Input } from '@/components/ui/input'
import { getI18n, recordLabel, registerFieldWidget, translateOr, type FieldWidgetProps } from '@/lib'
import { usePlacement } from '@/lib/placement'

/** Read-only display of the active placement project (falls back to the record's project id). */
function PlacementProjectWidget(props: FieldWidgetProps) {
  const i18n = getI18n()
  const { selection, projects } = usePlacement()
  const recordProjectId = String(props.value ?? '').trim()
  const projectId = recordProjectId || selection.projectId
  const project = projectId ? projects.find((item) => item.id === projectId) : undefined
  const label = projectId
    ? (project ? recordLabel(project as unknown as Record<string, unknown>) : '') || projectId
    : translateOr(i18n.t, ['mines.placement.no_project'], 'No project selected')

  return (
    <Input
      readOnly
      value={label}
      title={project ? `${label} (${project.code || project.id})` : label}
      aria-label={props.field.label || translateOr(i18n.t, ['mines.field.projectId'], 'Project')}
      className="cursor-default text-[var(--kg-text-secondary)]"
    />
  )
}

registerFieldWidget('placementProject', PlacementProjectWidget)
