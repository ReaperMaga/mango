/**
 * Files dropped from the system on a plugin's element (`mango.ui.onFileDrop`). The webview takes HTML5 drag and drop over
 * on the desktop (AGENTS.md), so a drop is a place in the window: what is visible there decides who gets it.
 * No Vue and no Tauri here (`ui/fileDrops.ts` feeds it), so the tests run it in plain Node.
 */

export interface FileDrop {
  over?(inside: boolean): void
  drop(paths: string[]): void
}

/** As much of an element as is needed to find who takes a drop on it. */
export interface DropNode { readonly parentElement: DropNode | null }

interface Zone { on: FileDrop; failed(e: unknown): void }

export function createDropZones() {
  /** An element's zones, the newest last. */
  const zones = new Map<DropNode, Zone[]>()
  let inside: Zone | null = null

  /** The innermost element that takes drops wins, and the newest of its zones. */
  function at(node: DropNode | null): Zone | null {
    for (let n = node; n; n = n.parentElement) {
      const zone = zones.get(n)?.at(-1)
      if (zone) return zone
    }
    return null
  }
  function tell(zone: Zone, fn: () => void) {
    try { fn() } catch (e) { zone.failed(e) }
  }
  function enter(zone: Zone | null) {
    if (zone === inside) return
    const before = inside
    inside = zone
    if (before) tell(before, () => before.on.over?.(false))
    if (zone) tell(zone, () => zone.on.over?.(true))
  }

  return {
    get size() { return zones.size },
    add(el: DropNode, on: FileDrop, failed: (e: unknown) => void): () => void {
      const zone: Zone = { on, failed }
      zones.set(el, [...zones.get(el) ?? [], zone])
      return () => {
        const left = (zones.get(el) ?? []).filter(z => z !== zone)
        if (left.length) zones.set(el, left)
        else zones.delete(el)
        if (inside === zone) inside = null
      }
    },
    /** Whether a drop on `node` is a plugin's: nobody else may take it then. */
    takes: (node: DropNode | null) => at(node) !== null,
    /** Files are held over `node` (null: over nothing, or gone). */
    over(node: DropNode | null) { enter(at(node)) },
    drop(node: DropNode | null, paths: string[]) {
      const zone = at(node)
      enter(null)
      if (zone && paths.length) tell(zone, () => zone.on.drop(paths))
    },
  }
}
