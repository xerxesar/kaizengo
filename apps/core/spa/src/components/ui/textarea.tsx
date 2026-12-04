import * as React from 'react'
import { cn } from '@/lib/utils'

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        'min-h-[4.5rem] w-full resize-y rounded-[var(--kg-radius)] border-0 border-b border-[var(--kg-border-strong)] bg-[var(--kg-field)] px-4 py-2.5 text-sm text-[var(--kg-text)] outline-none focus:border-[var(--kg-primary)] focus-visible:outline-[var(--kg-focus-ring)] focus-visible:outline-offset-[var(--kg-focus-offset)]',
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
)
Textarea.displayName = 'Textarea'
