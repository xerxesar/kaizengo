/** Shared Tailwind classes for UI primitives — kaizen theme tokens (--kg-*). */

/** Elevated record shell (KForm, KCollection). */
export const kRecordShellClass =
  'flex min-w-0 flex-col overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] shadow-[var(--kg-shadow-sm)]'
export const kRecordShellHeaderClass =
  'flex min-h-10 flex-wrap items-center gap-1.5 border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)] px-3 py-1.5'
export const kRecordShellBodyClass = 'flex min-w-0 flex-col gap-2 p-3'

export const inputClass = 'kg-control h-10 w-full px-4 text-sm'

export const textareaClass = 'kg-control min-h-[4.5rem] w-full resize-y px-4 py-2.5 text-sm'

export const buttonVariants = {
  primary:
    'bg-[var(--kg-primary)] text-white hover:opacity-90 disabled:opacity-50',
  secondary:
    'border border-[var(--kg-border-strong)] bg-[var(--kg-surface)] text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)] disabled:opacity-50',
  ghost:
    'bg-transparent text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)] disabled:opacity-50',
  danger: 'bg-[var(--kg-danger)] text-[var(--kg-text-on-color)] hover:opacity-90 disabled:opacity-50',
  'danger-soft':
    'border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] text-[var(--kg-danger)] hover:bg-[var(--kg-danger)] hover:text-[var(--kg-text-on-color)]',
  success:
    'border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] text-[var(--kg-success)] hover:bg-[var(--kg-success)] hover:text-[var(--kg-text-on-color)]',
  warning:
    'border border-[var(--kg-warning-border)] bg-[var(--kg-warning-bg)] text-[var(--kg-warning)] hover:bg-[var(--kg-warning)] hover:text-[var(--kg-text-on-color)]',
  info:
    'border border-[var(--kg-info-border)] bg-[var(--kg-info-bg)] text-[var(--kg-info)] hover:bg-[var(--kg-info)] hover:text-[var(--kg-text-on-color)]',
} as const

export const buttonSizes = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
} as const

export const selectTriggerClass =
  'kg-control inline-flex h-10 w-full items-center justify-between gap-2 px-4 text-sm disabled:cursor-not-allowed'

export const selectContentClass =
  'z-50 max-h-64 min-w-[calc(var(--radix-select-trigger-width)+1.75rem)] overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] py-1 shadow-[var(--kg-shadow-lg)]'

export const selectItemClass =
  'relative flex cursor-pointer items-center py-2 pl-3 pr-9 text-sm text-[var(--kg-text)] outline-none data-highlighted:bg-[var(--kg-surface-hover)] data-selected:font-semibold data-selected:text-[var(--kg-primary)]'

export const comboboxControlClass =
  'kg-control flex h-10 w-full items-center gap-2 px-4 disabled:cursor-not-allowed'

export const comboboxInputClass =
  'min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-[var(--kg-text)] outline-none placeholder:text-[var(--kg-text-muted)] disabled:cursor-not-allowed'

export const comboboxTriggerClass =
  'inline-flex shrink-0 cursor-pointer items-center border-0 bg-transparent p-0 text-sm text-[var(--kg-text-muted)] outline-none disabled:cursor-not-allowed'

export const fieldLabelClass = 'text-xs font-medium text-[var(--kg-text-secondary)]'
export const fieldHintClass = 'text-xxs text-[var(--kg-text-muted)] font-light'
export const fieldErrorClass = 'text-xs text-[var(--kg-danger)]'

export const dialogBackdropClass = 'fixed inset-0 z-[9000] bg-black/50'
export const dialogPositionerClass =
  'fixed inset-0 z-[9001] flex items-center justify-center p-4'
export const dialogContentClass =
  'flex max-h-[90vh] w-full flex-col bg-[var(--kg-surface)] shadow-[var(--kg-shadow-lg)] outline-none'

export const menuContentClass =
  'z-500000 min-w-48 overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] py-1 shadow-[var(--kg-shadow-lg)] outline-none'

export const menuItemClass =
  'flex cursor-pointer items-center px-4 py-2 text-sm text-[var(--kg-text)] outline-none data-highlighted:bg-[var(--kg-surface-hover)]'

export const checkboxControlClass =
  'flex h-4 w-4 items-center justify-center rounded-[var(--kg-radius-sm)] border border-[var(--kg-border-strong)] bg-[var(--kg-field)] data-checked:border-[var(--kg-primary)] data-checked:bg-[var(--kg-primary)] data-checked:text-[var(--kg-text-on-color)]'

export const progressTrackClass = 'h-1 w-full overflow-hidden rounded-[var(--kg-radius-pill)] bg-[var(--kg-border)]'
export const progressRangeClass =
  'h-full bg-[var(--kg-primary)] transition-all data-[progress=loading]:animate-pulse'

export const menubarLinkClass =
  'gap-1.5 inline-flex h-9 items-center border-b-2 border-transparent px-3 text-sm text-[var(--kg-text-secondary)] no-underline hover:text-[var(--kg-text)] data-current:border-[var(--kg-tab-indicator)] data-current:font-semibold data-current:text-[var(--kg-text)]'

export const treeItemClass =
  'flex w-full items-center gap-2 border-b border-[var(--kg-border)] px-5 py-3 text-left text-sm text-[var(--kg-text)] outline-none hover:bg-[var(--kg-surface-hover)] data-selected:border-l-[3px] data-selected:border-l-[var(--kg-primary)] data-selected:bg-[var(--kg-primary-subtle)] data-selected:text-[var(--kg-primary)]'

/** Semantic status surfaces — prefer these over raw Tailwind palette colors. */
export const badgeVariants = {
  default: 'bg-[var(--kg-surface-muted)] text-[var(--kg-text-secondary)]',
  muted: 'bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]',
  success: 'bg-[var(--kg-success-bg)] text-[var(--kg-success)]',
  danger: 'bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]',
  warning: 'bg-[var(--kg-warning-bg)] text-[var(--kg-warning)]',
  info: 'bg-[var(--kg-info-bg)] text-[var(--kg-info)]',
} as const

export const alertVariants = {
  info: 'border-[var(--kg-info-border)] bg-[var(--kg-info-bg)] text-[var(--kg-info)]',
  success: 'border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] text-[var(--kg-success)]',
  warning: 'border-[var(--kg-warning-border)] bg-[var(--kg-warning-bg)] text-[var(--kg-warning)]',
  danger: 'border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]',
} as const

export function kindTagClass(kind: string): string {
  switch (kind) {
    case 'query':
      return badgeVariants.info
    case 'command':
      return badgeVariants.success
    case 'view':
      return badgeVariants.default
    default:
      return badgeVariants.muted
  }
}
