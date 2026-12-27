/** Keys as the platform names them, and what a key event means here. */

/** `keyLabel(host, 'F')`: `Ctrl+F`, or `⌘F` on a Mac. */
export function keyLabel(host: { mac: boolean }, ...keys: string[]): string {
  return [host.mac ? '⌘' : 'Ctrl', ...keys.map(k => (host.mac && k === 'Shift' ? '⇧' : k))].join(host.mac ? '' : '+')
}

export const isMod = (host: { mac: boolean }, e: KeyboardEvent | PointerEvent | MouseEvent) => (host.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)

export function inTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target.tagName === 'TEXTAREA') return true
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(target.type)
}
