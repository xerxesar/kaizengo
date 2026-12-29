import { useState, type CSSProperties } from 'react'
import { AppWindow, icons, type LucideProps } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props = {
  /** Normalized app icon: `lucide:<Name>` or `/api/apps/<app>/icon`. */
  icon?: string | null
  /** App accent color; Lucide icons inherit it. */
  color?: string | null
  size?: number
  className?: string
  /** Accessible label; omit when the icon sits next to visible text. */
  label?: string
}

function lucideName(raw: string): string {
  let name = raw
  if (name.toLowerCase().startsWith('lucide:')) name = name.slice(7)
  name = name
    .split('-')
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
  if (name) name = name[0].toUpperCase() + name.slice(1)
  return name
}

function isImageRef(raw: string): boolean {
  return (
    raw.startsWith('/') ||
    raw.startsWith('data:') ||
    raw.startsWith('http://') ||
    raw.startsWith('https://')
  )
}

function colorStyle(color?: string | null): CSSProperties | undefined {
  const value = color?.trim()
  return value ? { color: value } : undefined
}

/** Renders an app icon from a Lucide name or a custom PNG/SVG URL. */
export function AppIcon({ icon, color, size = 16, className, label }: Props) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const raw = (icon ?? '').trim()
  const style = colorStyle(color)

  if (raw && isImageRef(raw)) {
    if (failedSrc !== raw) {
      return (
        <img
          src={raw}
          alt={label ?? ''}
          width={size}
          height={size}
          draggable={false}
          style={style}
          className={cn('shrink-0 object-contain', className)}
          onError={() => setFailedSrc(raw)}
        />
      )
    }
  } else if (raw) {
    const Icon = icons[lucideName(raw) as keyof typeof icons] ?? AppWindow
    const props: LucideProps = {
      size,
      className: cn('shrink-0', className),
      style,
      'aria-hidden': label ? undefined : true,
      'aria-label': label,
      role: label ? 'img' : undefined,
    }
    return <Icon {...props} />
  }

  const Fallback = AppWindow
  return (
    <Fallback
      size={size}
      className={cn('shrink-0', className)}
      style={style}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  )
}

type BadgeProps = Props & {
  /** Square badge size in pixels. */
  size?: number
}

/** A tinted square tile around an app icon, used in menus and lists. */
export function AppIconBadge({
  icon,
  color,
  size = 32,
  className,
  label,
}: BadgeProps) {
  const value = color?.trim()
  const style: CSSProperties = {
    width: size,
    height: size,
    ...(value
      ? {
          color: value,
          borderColor: `color-mix(in srgb, ${value} 24%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${value} 14%, transparent)`,
        }
      : {}),
  }
  return (
    <span
      style={style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-hover)]',
        className,
      )}
    >
      <AppIcon icon={icon} color={color} size={Math.round(size * 0.55)} label={label} />
    </span>
  )
}
