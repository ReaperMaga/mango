/** What a Unity file needs beside it: the files it names by their ids, and those that these name. */

import type { Entry } from '../model.ts'
import type { ContentCache } from '../store/content.ts'
import type { Contents } from '../store/contents.ts'
import { formatOf } from '../store/kinds.ts'
import { isUnitys } from '../viewer/unity/project.ts'
import type { Found } from './library.ts'

/** Kept as text with ids in it. Of a model they are in its `.meta`: the materials it was given in Unity. */
const TEXTS = new Set(['prefab', 'mat', 'asset', 'controller', 'overridecontroller', 'playable', 'mixer', 'spriteatlas', 'shadergraph', 'shadersubgraph'])
const MODELS = new Set(['fbx', 'obj', 'dae', '3ds'])
const MAX_BYTES = 20 * 1024 * 1024
const GUID = /"?\bguid\\?"?: ?\\?"?([0-9a-f]{32})\b/g

/** Files that name others by their ids. */
export const namesIds = (entry: Entry) => TEXTS.has(formatOf(entry.name))

export interface Uses {
  /** Each with where it is, seen from the file that needs it (`../Materials/wood.mat`). */
  files: { path: string; entry: Entry }[]
  /** Ids of no file here. Those of Unity's packages are among them, and nothing tells them apart. */
  unknown: number
}

/** Throws when there are more than `most`. */
export async function usesOf(content: Pick<ContentCache, 'read' | 'guids'>, { key, entry, contents }: Pick<Found, 'key' | 'entry' | 'contents'>, most: number, signal: AbortSignal): Promise<Uses> {
  const asked = new Set<string>()
  const files = new Map<string, Entry>([[entry.id, entry]])
  let unknown = 0
  let next = [entry]
  while (next.length) {
    const from = next
    next = []
    const found = await Promise.all(from.map(async (e) => {
      const at = namesIds(e) ? e : MODELS.has(formatOf(e.name)) ? contents.companion(e.id) : null
      if (!at || at.size > MAX_BYTES) return []
      const text = await (await content.read(key, at, { signal })).text()
      const ids = [...new Set(Array.from(text.matchAll(GUID), m => m[1]!))].filter(id => !asked.has(id) && !isUnitys(id))
      for (const id of ids) asked.add(id)
      return Promise.all(ids.map(id => content.guids.find(key, id, e)))
    }))
    for (const one of found.flat()) {
      if (!one) unknown++
      else if (!files.has(one.file.id)) {
        files.set(one.file.id, one.file)
        next.push(one.file)
      }
    }
    if (files.size > most) throw new Error(`it uses more than ${most} other files. Save the folder it is in and those of its materials, models and textures instead.`)
  }
  files.delete(entry.id)
  return { files: [...files.values()].map(e => ({ path: pathFrom(contents, entry, e), entry: e })), unknown }
}

/** From the folder of one file to another file, as a path in a file would have it. */
function pathFrom(contents: Contents, from: Entry, to: Entry): string {
  const home = contents.trail(from.parent)
  const there = contents.trail(to.parent)
  let shared = 0
  while (shared < home.length && home[shared]!.id === there[shared]?.id) shared++
  return [...home.slice(shared).map(() => '..'), ...[...there.slice(shared), to].map(e => encodeURIComponent(e.name))].join('/')
}
