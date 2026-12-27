/** The files of a package as a tree of rows, folders first. For 50 000 files: what is ticked and found are sums over the files in order. */

import { sortKey } from '../store/names.ts'
import type { PackageFile } from './package.ts'

export interface TreeNode {
  /** Its path. */
  readonly id: string
  readonly name: string
  readonly depth: number
  readonly file: PackageFile | null
  /** The files in it, or itself: from `first` up to `last`, in the order of `Tree.files`. */
  readonly first: number
  readonly last: number
  /** The row after everything in it. */
  readonly after: number
  readonly bytes: number
}

export interface Tree {
  nodes: readonly TreeNode[]
  /** In the order they show. */
  files: readonly PackageFile[]
}

interface Folder { folders: Map<string, Folder>; files: PackageFile[]; name: string }

export function treeOf(all: readonly PackageFile[]): Tree {
  const top: Folder = { folders: new Map(), files: [], name: '' }
  for (const f of all) {
    let at = top
    for (const name of f.folder.split('/').filter(Boolean)) {
      let next = at.folders.get(name)
      if (!next) at.folders.set(name, next = { folders: new Map(), files: [], name })
      at = next
    }
    at.files.push(f)
  }
  const nodes: TreeNode[] = []
  const files: PackageFile[] = []
  const inOrder = <T extends { name: string }>(list: Iterable<T>) =>
    Array.from(list, x => ({ x, key: sortKey(x.name) })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ x }) => x)
  const walk = (folder: Folder, path: string, depth: number) => {
    for (const f of inOrder(folder.folders.values())) {
      const id = path ? `${path}/${f.name}` : f.name
      const row = nodes.length
      const first = files.length
      nodes.push(null as never)
      walk(f, id, depth + 1)
      let bytes = 0
      for (let i = first; i < files.length; i++) bytes += files[i]!.size
      nodes[row] = { id, name: f.name, depth, file: null, first, last: files.length, after: nodes.length, bytes }
    }
    for (const f of inOrder(folder.files)) {
      nodes.push({ id: f.path, name: f.name, depth, file: f, first: files.length, last: files.length + 1, after: nodes.length + 1, bytes: f.size })
      files.push(f)
    }
  }
  walk(top, '', 0)
  return { nodes, files }
}

/** Which of `Tree.files`: 1 for those that are in. `upTo[i]`: how many of the first `i` are. */
export interface Marks { on: Uint8Array; upTo: Uint32Array }

export function marks(on: Uint8Array): Marks {
  const upTo = new Uint32Array(on.length + 1)
  for (let i = 0; i < on.length; i++) upTo[i + 1] = upTo[i]! + on[i]!
  return { on, upTo }
}
export const countIn = (m: Marks, n: { first: number; last: number }) => m.upTo[n.last]! - m.upTo[n.first]!

/** Every word is in the path, or it is not found. Null: nothing is looked for. */
export function find(tree: Tree, words: string): Marks | null {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
  if (!wanted.length) return null
  return marks(Uint8Array.from(tree.files, (f) => {
    const path = f.path.toLowerCase()
    return wanted.every(w => path.includes(w)) ? 1 : 0
  }))
}

/** What shows: nothing below a closed folder, and while something is looked for what is found, with the folders it is in. */
export function rowsOf(tree: Tree, closed: ReadonlySet<string>, found: Marks | null): TreeNode[] {
  const out: TreeNode[] = []
  for (let i = 0; i < tree.nodes.length;) {
    const n = tree.nodes[i]!
    if (found && !countIn(found, n)) i = n.after
    else {
      out.push(n)
      i = !found && !n.file && closed.has(n.id) ? n.after : i + 1
    }
  }
  return out
}

/** Ticks or clears a node; of a folder only what shows while something is looked for. */
export function mark(ticked: Marks, n: { first: number; last: number }, to: boolean, found: Marks | null): Marks {
  const on = ticked.on.slice()
  for (let i = n.first; i < n.last; i++) if (!found || found.on[i]) on[i] = to ? 1 : 0
  return marks(on)
}
