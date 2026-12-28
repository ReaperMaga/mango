/**
 * Files dropped from the system on a plugin's element (`mango.ui.onFileDrop`). The webview takes HTML5 drag and drop over
 * on the desktop (AGENTS.md), so a drop is a place in the window: what is visible there decides who gets it.
 * No Vue and no Tauri here (`ui/fileDrops.ts` feeds it), so the tests run it in plain Node.
 */

/** `T`: a path on the desktop; Mango Cloud's dashboard, a page in a browser, has the files themselves. */
export interface FileDrop<T = string> {
  over?(inside: boolean): void
  drop(files: T[]): void
}

/** As much of an element as is needed to find who takes a drop on it. */
export interface DropNode { readonly parentElement: DropNode | null }

interface Zone<T> { on: FileDrop<T>; failed(e: unknown): void }

export function createDropZones<T = string>() {
  /** An element's zones, the newest last. */
  const zones = new Map<DropNode, Zone<T>[]>()
  let inside: Zone<T> | null = null

  /** The innermost element that takes drops wins, and the newest of its zones. */
  function at(node: DropNode | null): Zone<T> | null {
    for (let n = node; n; n = n.parentElement) {
      const zone = zones.get(n)?.at(-1)
      if (zone) return zone
    }
    return null
  }
  function tell(zone: Zone<T>, fn: () => void) {
    try { fn() } catch (e) { zone.failed(e) }
  }
  function enter(zone: Zone<T> | null) {
    if (zone === inside) return
    const before = inside
    inside = zone
    if (before) tell(before, () => before.on.over?.(false))
    if (zone) tell(zone, () => zone.on.over?.(true))
  }

  return {
    get size() { return zones.size },
    add(el: DropNode, on: FileDrop<T>, failed: (e: unknown) => void): () => void {
      const zone: Zone<T> = { on, failed }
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
    drop(node: DropNode | null, files: T[]) {
      const zone = at(node)
      enter(null)
      if (zone && files.length) tell(zone, () => zone.on.drop(files))
    },
  }
}
