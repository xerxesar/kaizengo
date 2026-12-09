/** Modifier / button state from a click (React or DOM). */
export type NavClick = {
  button?: number
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
  defaultPrevented?: boolean
  preventDefault?: () => void
}

/** Ctrl/Cmd/Shift/middle-click — let the browser open a new tab/window. */
export function wantsNewTab(event?: NavClick | null): boolean {
  if (!event) return false
  if (event.altKey) return false
  return Boolean(event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1)
}

export function isPlainLeftClick(event: NavClick): boolean {
  return (event.button ?? 0) === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
}
