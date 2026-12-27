/**
 * Unity's `.meta` files: `Crate.fbx.meta` has the id that materials and prefabs refer to `Crate.fbx` by, so it must never be apart from
 * it. A `.meta` beside what it is of (a file or a folder) is that one's companion: not shown, and it goes wherever its owner goes.
 * One without its owner is a file like any other.
 */

export const META = '.meta'
const IS_META = /\.meta$/i

/** The name of what a file called so is the `.meta` of; null for every other file. A `.meta` has none of its own. */
export function ownerName(name: string): string | null {
  if (!IS_META.test(name)) return null
  const owner = name.slice(0, -META.length)
  return owner && !IS_META.test(owner) ? owner : null
}

/**
 * Who belongs to whom among entries of one folder that differ in case at most: by the exact name, and in another case only where
 * there is no doubt (Windows and macOS take that for the companion, too).
 */
export function pairs<O extends { name: string }, M extends { name: string }>(owners: readonly O[], metas: readonly M[]): [O, M][] {
  if (!owners.length || !metas.length) return []
  const out: [O, M][] = []
  const alone = new Set(owners)
  const left: M[] = []
  for (const m of metas) {
    const name = ownerName(m.name)
    const owner = [...alone].find(o => o.name === name)
    if (owner) {
      alone.delete(owner)
      out.push([owner, m])
    } else left.push(m)
  }
  if (alone.size === 1 && left.length === 1) out.push([[...alone][0]!, left[0]!])
  return out
}
