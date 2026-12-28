/** The folders of a collection that something can be moved to. */

import type { Entry } from '../model.ts'
import type { Contents } from '../store/index.ts'

/** `id` null: the collection itself. `path`: the folders above it, with `/`. */
export interface Target { id: string | null; name: string; depth: number; path: string }

/** All of them as a tree, each below the one it is in, without those that are moved and what is in them. */
export function targetsFor(contents: Contents, moving: readonly Entry[], top: string): Target[] {
  const out: Target[] = [{ id: null, name: top, depth: 0, path: '' }]
  const going = new Set(moving.map(e => e.id))
  const walk = (parent: string | null, depth: number, path: string) => {
    for (const e of contents.children(parent, { sort: { by: 'name', down: false } })) {
      if (e.kind !== 'folder' || going.has(e.id)) continue
      out.push({ id: e.id, name: e.name, depth, path })
      walk(e.id, depth + 1, path ? `${path}/${e.name}` : e.name)
    }
  }
  walk(null, 1, '')
  return out
}

/** Those whose name has all of the words, or with the ones above them. */
export function findTargets(targets: readonly Target[], query: string): Target[] {
  const words = query.toLowerCase().split(/[\s/]+/).filter(Boolean)
  if (!words.length) return [...targets]
  const last = words.at(-1)!
  return targets.filter((t) => {
    const whole = `${t.path}/${t.name}`.toLowerCase()
    return t.name.toLowerCase().includes(last) && words.every(w => whole.includes(w))
  })
}

/** The folder all of them are in; undefined when they are in more than one. */
export function placeOf(entries: readonly Entry[]): string | null | undefined {
  const first = entries[0]?.parent
  return entries.every(e => e.parent === first) ? first : undefined
}
