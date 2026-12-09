import { t } from '@/lib'

/** Canvas port id → label (edges and node handles share vocabulary). */
export function portLabelText(port: string): string {
  if (port === 'yes') return t('workflow.editor.edge_yes')
  if (port === 'no') return t('workflow.editor.edge_no')
  if (port === 'run') return t('workflow.editor.edge_run')
  if (port === 'release') return t('workflow.editor.edge_release')
  if (port === 'out') return t('workflow.editor.port_out')
  return port
}