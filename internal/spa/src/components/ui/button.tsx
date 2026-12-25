import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'
import * as React from 'react'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--kg-radius)] font-medium shadow-[var(--kg-bevel)] transition outline-none focus-visible:outline-[var(--kg-focus-ring)] focus-visible:outline-offset-[var(--kg-focus-offset)] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-[var(--kg-primary)] text-[var(--kg-text-on-color)] hover:bg-[var(--kg-primary-hover)]',
        secondary:
          'border border-[var(--kg-border-strong)] bg-[var(--kg-surface)] text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)]',
        outline:
          'border border-[var(--kg-border-strong)] bg-transparent text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)]',
        ghost: 'bg-transparent text-[var(--kg-text)] shadow-none hover:bg-[var(--kg-surface-hover)]',
        link: 'bg-transparent text-[var(--kg-primary)] shadow-none underline-offset-4 hover:underline',
        danger: 'bg-[var(--kg-danger)] text-[var(--kg-text-on-color)] hover:opacity-90',
        'danger-soft':
          'border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] text-[var(--kg-danger)] hover:bg-[var(--kg-danger)] hover:text-[var(--kg-text-on-color)]',
        success:
          'border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] text-[var(--kg-success)] hover:bg-[var(--kg-success)] hover:text-[var(--kg-text-on-color)]',
        warning:
          'border border-[var(--kg-warning-border)] bg-[var(--kg-warning-bg)] text-[var(--kg-warning)] hover:bg-[var(--kg-warning)] hover:text-[var(--kg-text-on-color)]',
        info:
          'border border-[var(--kg-info-border)] bg-[var(--kg-info-bg)] text-[var(--kg-info)] hover:bg-[var(--kg-info)] hover:text-[var(--kg-text-on-color)]',
      },
      size: {
        sm: 'h-[var(--kg-control-height-sm)] px-3 text-sm',
        md: 'h-[var(--kg-control-height)] px-4 text-sm',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />
  },
)
Button.displayName = 'Button'

export { buttonVariants }
