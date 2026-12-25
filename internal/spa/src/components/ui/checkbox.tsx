import * as React from 'react'
import * as CheckboxPrimitive from '@radix-ui/react-checkbox'
import { Check, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, checked, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    checked={checked}
    className={cn(
      'flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--kg-radius-sm)] border border-[var(--kg-border-strong)] bg-[var(--kg-field)] data-[state=checked]:border-[var(--kg-primary)] data-[state=checked]:bg-[var(--kg-primary)] data-[state=checked]:text-[var(--kg-text-on-color)] data-[state=indeterminate]:border-[var(--kg-primary)] data-[state=indeterminate]:bg-[var(--kg-primary)] data-[state=indeterminate]:text-[var(--kg-text-on-color)]',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator>
      {checked === 'indeterminate' ? (
        <Minus className="h-3 w-3" strokeWidth={3} />
      ) : (
        <Check className="h-3 w-3" />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
))
Checkbox.displayName = CheckboxPrimitive.Root.displayName
