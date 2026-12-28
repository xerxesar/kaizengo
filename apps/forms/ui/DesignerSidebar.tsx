import { ArrowDown, ArrowUp, FileText, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, t } from '@/lib'
import type { Definition } from './form-api'
import { QUESTION_TYPES, type DesignerActions } from './designer-model'
import { questionTypeIcon } from './designer-icons'

type Props = {
  definition: Definition
  activePageIndex: number
  onSelectPage: (index: number) => void
  actions: DesignerActions
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
      {children}
    </h2>
  )
}

export function DesignerSidebar({ definition, activePageIndex, onSelectPage, actions }: Props) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-[5.5rem] lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
      <section className="rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
        <SectionTitle>{t('forms.designer.pages')}</SectionTitle>
        <ul className="space-y-1">
          {definition.pages.map((page, index) => {
            const active = index === activePageIndex
            const title = page.title?.trim() || t('forms.designer.page_fallback', index + 1)
            return (
              <li key={page.name} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectPage(index)}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm transition-colors',
                    active
                      ? 'bg-[var(--kg-accent-soft)] font-medium text-[var(--kg-text)]'
                      : 'text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)]',
                  )}
                >
                  <FileText className="size-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
                  <span className="truncate">{title}</span>
                  <span className="ms-auto text-[10px] tabular-nums text-[var(--kg-text-muted)]">
                    {page.elements.length}
                  </span>
                </button>
                <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 px-0"
                    disabled={index === 0}
                    onClick={() => actions.movePage(index, -1)}
                    aria-label={t('forms.designer.move_up')}
                    title={t('forms.designer.move_up')}
                  >
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 px-0"
                    disabled={index >= definition.pages.length - 1}
                    onClick={() => actions.movePage(index, 1)}
                    aria-label={t('forms.designer.move_down')}
                    title={t('forms.designer.move_down')}
                  >
                    <ArrowDown className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 px-0"
                    disabled={definition.pages.length <= 1}
                    onClick={() => actions.deletePage(index)}
                    aria-label={t('forms.designer.delete_page')}
                    title={t('forms.designer.delete_page')}
                  >
                    <Trash2 className="size-3.5 text-[var(--kg-danger)]" />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3 w-full"
          onClick={actions.addPage}
        >
          <Plus className="size-4" />
          {t('forms.designer.add_page')}
        </Button>
      </section>

      <section className="rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
        <SectionTitle>{t('forms.designer.palette')}</SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          {QUESTION_TYPES.map((type) => {
            const Icon = questionTypeIcon(type.value)
            return (
              <Button
                key={type.value}
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start gap-1.5 px-2 text-xs"
                onClick={() => actions.addQuestion(activePageIndex, type.value)}
                title={t(type.labelKey)}
              >
                <Icon className="size-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
                <span className="truncate">{t(type.labelKey)}</span>
              </Button>
            )
          })}
        </div>
      </section>
    </aside>
  )
}
