/** Paths in a collection, with `/`. On this computer they are the entries' ids. */

export function parentOf(path: string): string | null {
  const at = path.lastIndexOf('/')
  return at < 0 ? null : path.slice(0, at)
}

export const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const joined = (parent: string | null, name: string) => (parent ? `${parent}/${name}` : name)

/** `crate.png`, 2: `crate (2).png`, as the server numbers them. */
export function numbered(name: string, n: number): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

/** Where `path` is once `from` is at `to`; null when that does not touch it. */
export function movedTo(path: string, from: string, to: string): string | null {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : null
}

/** Without those that are inside another of them: a folder takes what is in it along. */
export function outermost(paths: readonly string[]): string[] {
  const all = new Set(paths)
  return [...all].filter((p) => {
    for (let up = parentOf(p); up !== null; up = parentOf(up)) if (all.has(up)) return false
    return true
  })
}
