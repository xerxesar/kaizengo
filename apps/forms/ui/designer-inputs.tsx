import { cn } from '@/lib'

/**
 * Borderless inline field used on the designer canvas (Notion-style editing):
 * invisible chrome until hover/focus, no dependency on `.kg-control` chrome.
 */
export function InlineInput({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      {...props}
      className={cn(
        'w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm text-[var(--kg-text)] outline-none transition-colors placeholder:text-[var(--kg-text-muted)] hover:border-[var(--kg-border)] focus:border-[var(--kg-accent)] focus:bg-[var(--kg-surface)]',
        className,
      )}
    />
  )
}
