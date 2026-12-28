function escapeHtml(text: string) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeMediaUrl(raw: string): string | null {
  const url = raw.trim()
  if (/^https?:\/\//i.test(url) || url.startsWith('/')) return url
  return null
}

function anchorHtml(url: string, label: string) {
  const href = /^https?:\/\//i.test(url) ? url : `https://${url}`
  const safeHref = safeMediaUrl(href)
  if (!safeHref) return escapeHtml(label)
  return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
}

/**
 * Link bare URLs and domain names in plain (already-untrusted) text while
 * keeping newlines as line breaks.
 */
function renderPlainText(text: string): string {
  const pattern =
    /((?:https?:\/\/|www\.)[^\s<>"'()]+|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[^\s<>"'()]*)?)/gi
  let out = ''
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > 0 && /[A-Za-z0-9@._-]/.test(text[match.index - 1])) continue
    let url = match[0]
    let trailing = ''
    const punctuation = url.match(/[.,;:!?]+$/)
    if (punctuation) {
      trailing = punctuation[0]
      url = url.slice(0, -trailing.length)
    }
    if (!url) continue
    out += escapeHtml(text.slice(last, match.index)).replace(/\n/g, '<br/>')
    out += anchorHtml(url, url)
    out += escapeHtml(trailing).replace(/\n/g, '<br/>')
    last = match.index + match[0].length
  }
  out += escapeHtml(text.slice(last)).replace(/\n/g, '<br/>')
  return out
}

/**
 * Minimal inline media renderer for SurveyJS text (question titles,
 * descriptions, choice labels). Escapes HTML and converts markdown images
 * `![alt](url)` / links `[text](url)`, bare URLs/domains, and line breaks.
 * Only safe URLs (https?:// or app-relative) are rendered.
 */
export function renderTextMedia(text: string): string {
  const src = text ?? ''
  const pattern = /(!?)\[([^\]]*)\]\(([^)\s]+)\)/g
  let out = ''
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(src)) !== null) {
    out += renderPlainText(src.slice(last, match.index))
    const isImage = match[1] === '!'
    const label = escapeHtml(match[2])
    const safe = safeMediaUrl(match[3])
    if (!safe) {
      out += escapeHtml(match[0])
    } else if (isImage) {
      out += `<img src="${escapeHtml(safe)}" alt="${label}" style="max-width:100%;height:auto;border-radius:8px;display:block;margin:8px 0" />`
    } else {
      out += `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label || escapeHtml(safe)}</a>`
    }
    last = match.index + match[0].length
  }
  out += renderPlainText(src.slice(last))
  return out
}
