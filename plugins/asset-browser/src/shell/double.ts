import type { AssetHost } from '../host.ts'
import type { Entry } from '../model.ts'
import { isMod } from '../ui/keys.ts'

const APART_MS = 450
const APART_PX = 5

/**
 * Two quick presses on one spot open what the first one was on. The browser's own double click will not do: the first press brings the
 * preview in, and by the second another file may stand there, or the preview itself. `not`: presses that mean something else.
 */
export function useDouble(host: Pick<AssetHost, 'mac'>, at: (index: number) => Entry | null, open: (entry: Entry) => void, not: (e: PointerEvent) => boolean = () => false) {
  let last: { entry: Entry; x: number; y: number; at: number } | null = null
  return {
    /** On the box around both, before anything in it. */
    onDown(e: PointerEvent) {
      const before = last
      last = null
      if (e.button !== 0 || e.shiftKey || isMod(host, e) || not(e)) return
      if (before && e.timeStamp - before.at < APART_MS && Math.hypot(e.clientX - before.x, e.clientY - before.y) < APART_PX) {
        e.preventDefault()
        e.stopPropagation()
        // Once it is up again: the press belongs to nothing that comes now.
        window.addEventListener('pointerup', () => open(before.entry), { once: true, capture: true })
        return
      }
      const el = e.target as Element
      const index = el.closest('input') ? undefined : el.closest<HTMLElement>('[data-i]')?.dataset.i
      const entry = index === undefined ? null : at(Number(index))
      if (entry) last = { entry, x: e.clientX, y: e.clientY, at: e.timeStamp }
    },
  }
}
