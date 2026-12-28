import { KaizenGoError } from './errors'
import type { Content, PuckData, PuckLayoutInput } from './types'

export function parseJsonMap(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return {}
    }
  }
  return {}
}

export function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? '').trim()).filter(Boolean)
  }
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (Array.isArray(parsed)) {
      return parsed.map((item) => String(item ?? '').trim()).filter(Boolean)
    }
  } catch {
    /* fall through to comma-separated */
  }
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** URL path for a published content item (page → `/path`, post → `/blog/slug`). */
export function contentHref(content: Pick<Content, 'kind' | 'path'>): string {
  if (content.kind === 'entry') return `/blog/${content.path}`
  if (!content.path || content.path === 'home') return '/'
  return `/${content.path}`
}

/** Convert a page layout JSON (Puck data envelope) into a safe object shape. */
export function toPuckData(raw: unknown): PuckData {
  let doc: Record<string, unknown> = {}
  if (raw && typeof raw === 'object') doc = raw as Record<string, unknown>
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object') doc = parsed as Record<string, unknown>
    } catch {
      doc = {}
    }
  }
  const rootRaw = doc.root && typeof doc.root === 'object' ? (doc.root as Record<string, unknown>) : {}
  const rootProps =
    rootRaw.props && typeof rootRaw.props === 'object'
      ? (rootRaw.props as Record<string, unknown>)
      : {}
  const normalize = (rawContent: unknown): Array<{ type: string; props: Record<string, unknown> }> => {
    if (!Array.isArray(rawContent)) return []
    return rawContent
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => {
        const props: Record<string, unknown> = {}
        const rawProps =
          item.props && typeof item.props === 'object' ? (item.props as Record<string, unknown>) : {}
        for (const [key, value] of Object.entries(rawProps)) {
          // Recursively normalise Puck slot content arrays (nested blocks).
          if (
            Array.isArray(value) &&
            value.some((v) => v && typeof v === 'object' && 'type' in (v as object))
          ) {
            props[key] = normalize(value)
          } else {
            props[key] = value
          }
        }
        return {
          type: String(item.type || ''),
          props: {
            ...props,
            id: typeof props.id === 'string' && props.id ? props.id : `block-${Math.random().toString(36).slice(2)}`,
          },
        }
      })
  }
  const content = normalize(doc.content)
  const zones =
    doc.zones && typeof doc.zones === 'object'
      ? (doc.zones as Record<string, Array<{ type: string; props: Record<string, unknown> }>>)
      : undefined
  const schemaVersion = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : undefined
  return {
    root: { props: rootProps },
    content,
    ...(zones ? { zones } : {}),
    ...(schemaVersion !== undefined ? { schemaVersion } : {}),
  }
}

/**
 * Serialize Puck layout data for `page.layout` storage.
 *
 * Accepts either the object emitted by the Puck editor (`Data`), a plain
 * layout object, or a raw JSON string. Nested slot blocks are normalized and a
 * schemaVersion is stamped (default 3) so the frontend can evolve layouts.
 */
export function serializePuckData(input: PuckLayoutInput, options: { pretty?: boolean } = {}): string {
  let source: Record<string, unknown>
  if (typeof input === 'string') {
    if (!input.trim()) {
      source = { root: { props: {} }, content: [] }
    } else {
      let parsed: unknown
      try {
        parsed = JSON.parse(input)
      } catch {
        throw new KaizenGoError('Puck layout is not valid JSON')
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new KaizenGoError('Puck layout must be a JSON object')
      }
      source = parsed as Record<string, unknown>
    }
  } else if (input && typeof input === 'object' && !Array.isArray(input)) {
    source = input as Record<string, unknown>
  } else {
    throw new KaizenGoError('Puck layout must be an object or JSON string')
  }
  const normalized = toPuckData(source)
  const schemaVersion = typeof source.schemaVersion === 'number' ? source.schemaVersion : 3
  const doc = { ...normalized, schemaVersion }
  return options.pretty === false ? JSON.stringify(doc) : JSON.stringify(doc, null, 2)
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function tiptapNodeToHtml(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return ''
  const node = raw as Record<string, unknown>
  const type = String(node.type || '')
  const children = Array.isArray(node.content)
    ? node.content.map(tiptapNodeToHtml).join('')
    : ''
  if (type === 'text') return escapeHtml(String(node.text ?? ''))
  if (type === 'hardBreak') return '<br>'
  if (type === 'paragraph') return `<p>${children}</p>`
  if (type === 'heading') {
    const attrs = (node.attrs ?? {}) as Record<string, unknown>
    const level = Number(attrs.level) >= 1 && Number(attrs.level) <= 6 ? Number(attrs.level) : 2
    return `<h${level}>${children}</h${level}>`
  }
  if (type === 'bulletList') return `<ul>${children}</ul>`
  if (type === 'orderedList') return `<ol>${children}</ol>`
  if (type === 'listItem') return `<li>${children}</li>`
  if (type === 'blockquote') return `<blockquote>${children}</blockquote>`
  if (type === 'codeBlock') return `<pre><code>${children}</code></pre>`
  if (type === 'bold' || type === 'strong') return `<strong>${children}</strong>`
  if (type === 'italic' || type === 'em') return `<em>${children}</em>`
  if (type === 'link') {
    const attrs = (node.attrs ?? {}) as Record<string, unknown>
    return `<a href="${escapeHtml(String(attrs.href ?? ''))}">${children}</a>`
  }
  return children
}

/** Extract HTML body for a post/entry (supports { body: { html } }, raw HTML, and Tiptap JSON). */
export function entryHtml(content: Pick<Content, 'body' | 'excerpt'> | null | undefined): string {
  if (!content) return ''
  const body = (content.body ?? {}) as Record<string, unknown>
  const inner = body.body
  if (typeof inner === 'string') return inner
  if (inner && typeof inner === 'object') {
    const map = inner as Record<string, unknown>
    if (typeof map.html === 'string') return map.html
    if (String(map.type || '') === 'doc' && Array.isArray(map.content)) {
      return map.content.map(tiptapNodeToHtml).join('')
    }
  }
  if (typeof body.html === 'string') return body.html
  if (String(body.type || '') === 'doc' && Array.isArray(body.content)) {
    return body.content.map(tiptapNodeToHtml).join('')
  }
  return content.excerpt ? `<p>${escapeHtml(content.excerpt)}</p>` : ''
}

export function formatDate(value: string | null | undefined, locale = 'en'): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return date.toLocaleDateString(locale === 'fa' ? 'fa-IR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return date.toLocaleDateString()
  }
}

/** Build CSS custom properties from the site theme object. */
export function themeCssVars(theme: Record<string, unknown> | null | undefined): Record<string, string> {
  const t = theme ?? {}
  const str = (key: string, fallback: string) => {
    const v = t[key]
    return v == null || v === '' ? fallback : String(v)
  }
  const px = (key: string, fallback: number) => {
    const n = Number(t[key])
    return `${Number.isFinite(n) && n > 0 ? n : fallback}px`
  }
  return {
    '--primary': str('primaryColor', '#342c18'),
    '--primary-hover': str('primaryHover', str('primaryColor', '#4a3f24')),
    '--bg': str('backgroundColor', '#f3ead6'),
    '--surface': str('surfaceColor', '#faf6ec'),
    '--surface-muted': str('surfaceMuted', 'color-mix(in srgb, var(--surface) 82%, var(--border))'),
    '--text': str('textColor', '#241e14'),
    '--text-muted': str('textMuted', '#5e5344'),
    '--border': str('borderColor', '#e0d3b8'),
    '--border-strong': str('borderStrong', 'color-mix(in srgb, var(--border) 60%, var(--text))'),
    '--radius': px('borderRadius', 8),
    '--font': str('fontFamily', 'Inter, system-ui, -apple-system, sans-serif'),
    '--font-display': str('displayFont', '"Source Serif 4", "Iowan Old Style", Georgia, serif'),
    '--max-w': str('maxWidth', '76rem'),
  }
}
