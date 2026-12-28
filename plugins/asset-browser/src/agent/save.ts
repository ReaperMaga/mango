/** `save_assets`: files of collections as files of the folder a chat works in, each model, prefab and material with what it names. */

import type { Entry } from '../model.ts'
import type { ContentCache } from '../store/content.ts'
import { filesIn } from '../store/collections.ts'
import { META } from '../store/companions.ts'
import { formatOf } from '../store/kinds.ts'
import type { Viewer } from '../viewer/types.ts'
import { bytes, count, plain } from './facts.ts'
import type { Found, Library } from './library.ts'
import { listOf, namesOf } from './previews.ts'
import { namesIds, usesOf } from './uses.ts'

export const MOST_REFS = 50
export const MOST_FILES = 200
/** Models that are opened to see what they name. */
const MAX_OPENED = 300_000_000
/** Formats that keep textures or shapes in other files. */
const NAMES_FILES = new Set(['gltf', 'glb', 'fbx', 'obj', 'dae', '3ds'])
const AT_ONCE = 4
const LINES = 60

export interface SaveTools {
  library: Library
  content: Pick<ContentCache, 'read' | 'neighbourOf' | 'namedBy' | 'guids'>
  viewer(): Promise<Pick<Viewer, 'look'>>
  call<T>(command: string, args: Record<string, unknown>): Promise<T>
}

/** A file on its way. `folder`: below the one that was asked for, with `/`. */
export interface Planned { found: Pick<Found, 'collection'>; entry: Entry; folder: string; name: string; meta?: Entry }

/** The folder of the chat's own folder that an agent means, with `/`; empty for that folder itself. */
export function folderIn(workdir: string, given: unknown): string {
  const said = typeof given === 'string' ? given.trim() : ''
  let path = said.replaceAll('\\', '/')
  const root = workdir.replaceAll('\\', '/').replace(/^env:\/\/[^/]+\/[^/]+/, '').replace(/\/+$/, '')
  if (/^(\/|[a-z]:)/i.test(path)) {
    const windows = /^[a-z]:/i.test(root)
    const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b)
    if (!same(`${path.replace(/\/+$/, '')}/`.slice(0, root.length + 1), `${root}/`)) throw outside(said)
    path = path.slice(root.length)
  }
  const parts = path.split('/').filter(p => p && p !== '.')
  if (parts.includes('..')) throw outside(said)
  return parts.join('/')
}
const outside = (said: string) => new Error(`"${plain(said, 200)}" is outside the folder this chat works in. Name a folder in it, like "assets/props".`)

/**
 * Where a model and what it names go so that its paths lead there. `named`: the paths as the model has them. A model that looks above
 * itself (`../textures/a.png`) keeps the folders it is in for that (`above`, the innermost last).
 */
export function layout<T extends { name: string }>(above: readonly string[], named: readonly { path: string; entry: T }[]): { folder: string; files: { entry: T; folder: string; name: string }[] } {
  const parsed = named.map(({ path, entry }) => {
    const said = path.trim().replaceAll('\\', '/')
    let clean = said
    try { clean = decodeURIComponent(said) } catch { /* a name with a % in it */ }
    const parts = clean.split('/').filter(p => p && p !== '.')
    let up = 0
    while (parts[up] === '..') up++
    const folders = parts.slice(up, -1)
    const name = parts.at(-1) ?? entry.name
    // From the disk of whoever made it: found by its name alone, and engines look beside the model for these.
    const lost = /^(\/|[a-z]:|file:)/i.test(clean) || up > above.length || folders.some(p => p === '..' || /[:*?"<>|\p{Cc}]/u.test(p) || /[. ]$/.test(p))
    // The path's own upper and lower case: many systems tell them apart.
    const same = name.toLowerCase() === entry.name.toLowerCase()
    return { entry, name: same ? name : entry.name, up: lost ? 0 : up, folders: lost ? [] : folders }
  })
  const depth = Math.max(0, ...parsed.map(p => p.up))
  const own = depth ? above.slice(-depth) : []
  return {
    folder: own.join('/'),
    files: parsed.map(p => ({ entry: p.entry, name: p.name, folder: [...own.slice(0, own.length - p.up), ...p.folders].join('/') })),
  }
}

/** A model and the files it names, found by opening it. */
async function withNamed(tools: SaveTools, found: Found, signal: AbortSignal, notes: string[]): Promise<Planned[]> {
  const { key, entry } = found
  const alone: Planned[] = [{ found, entry, folder: '', name: entry.name }]
  const unknown = (why: string) => {
    notes.push(`${plain(entry.name)}: ${why}, so the files it may need are not known.`)
    return alone
  }
  if (entry.size > MAX_OPENED) return unknown('it is too large to open here')
  const named = new Map<string, { path: string; entry: Entry }>()
  const which = tools.content.namedBy(key, entry)
  const read = tools.content.neighbourOf(key, entry, signal)
  let missing: string[] | undefined
  try {
    const viewer = await tools.viewer()
    const blob = await tools.content.read(key, entry, { signal })
    const look = await viewer.look({
      name: entry.name,
      blob,
      neighbour: async (path) => {
        const there = which(path)
        if (there && !named.has(there.id)) named.set(there.id, { path, entry: there })
        return read(path)
      },
    }, signal)
    if (look.info.failed) unknown('it could not be opened')
    missing = look.missing
  } catch (e) {
    if (signal.aborted) throw e
    return unknown('it could not be opened')
  }
  // The materials it was given in Unity: the model's own names for its textures come first.
  const uses = await usesOf(tools.content, found, MOST_FILES, signal)
  for (const u of uses.files) if (!named.has(u.entry.id)) named.set(u.entry.id, u)
  const lost = missing?.filter(path => !path.startsWith('unity:'))
  if (lost?.length) notes.push(`${plain(entry.name)} names files that are not in the collection: ${namesOf(lost)}.`)
  noteUnknown(entry, uses.unknown, notes)
  return placed(found, [...named.values()])
}

/** A prefab, a material or the like and the files it needs, each in its folder as in the collection. */
async function withUsed(tools: SaveTools, found: Found, signal: AbortSignal, notes: string[]): Promise<Planned[]> {
  const uses = await usesOf(tools.content, found, MOST_FILES, signal)
  noteUnknown(found.entry, uses.unknown, notes)
  return placed(found, uses.files)
}

function noteUnknown(entry: Entry, n: number, notes: string[]) {
  if (n) notes.push(`${plain(entry.name)} and what it uses name ${count(n, 'Unity GUID')} of no file in the collection: files that are missing, or parts of Unity packages the project needs.`)
}

function placed(found: Found, named: readonly { path: string; entry: Entry }[]): Planned[] {
  const { entry, contents } = found
  const above = contents.folderPath(entry.parent).split('/').filter(Boolean)
  const at = layout(above, named)
  return [{ found, entry, folder: at.folder, name: entry.name }, ...at.files.map(f => ({ ...f, found }))]
}

const pathOf = (folder: string, p: Pick<Planned, 'folder' | 'name'>) => [folder, p.folder, p.name].filter(Boolean).join('/')

export interface SaveCall { workdir: string; signal: AbortSignal }

export async function saveAssets(tools: SaveTools, args: Record<string, unknown>, { workdir, signal }: SaveCall): Promise<string> {
  const refs = listOf(args.refs)
  if (!refs.length) throw new Error('"refs" is needed: references from search_assets.')
  if (refs.length > MOST_REFS) throw new Error(`At most ${MOST_REFS} references in one call; a folder counts as one.`)
  const folder = folderIn(workdir, args.folder)
  const replace = args.replace === true

  const failed: string[] = []
  const notes: string[] = []
  const late: string[] = []
  const plan = new Map<string, Planned>()
  const add = (p: Planned) => {
    // Two names that differ in case alone are one file on many systems.
    const path = pathOf(folder, p)
    const there = plan.get(path.toLowerCase())
    if (!there) plan.set(path.toLowerCase(), p)
    else if (there.entry.id !== p.entry.id || there.found.collection.id !== p.found.collection.id) failed.push(`${plain(path)}: another of these files has the same name there. Save it to another folder.`)
  }
  for (const ref of refs) {
    if (signal.aborted) {
      late.push(plain(ref))
      continue
    }
    try {
      const found = await tools.library.find(ref, signal)
      const { entry, contents } = found
      if (entry.kind === 'folder') {
        const files = filesIn(contents, [entry])
        const metas = new Map(files.flatMap(f => (f.metaOf ? [[f.metaOf, f] as const] : [])))
        for (const f of files) {
          if (!f.metaOf) add({ found, entry: f.entry, folder: f.folder, name: f.entry.name, meta: metas.get(f.entry.id)?.entry })
          // A folder's own has no file to go with.
          else if (contents.entry(f.metaOf)?.kind === 'folder') add({ found, entry: f.entry, folder: f.folder, name: f.entry.name })
        }
        if (!files.length) notes.push(`${plain(found.ref)} is an empty folder.`)
      } else {
        const all = NAMES_FILES.has(formatOf(entry.name)) ? await withNamed(tools, found, signal, notes) : namesIds(entry) ? await withUsed(tools, found, signal, notes) : [{ found, entry, folder: '', name: entry.name }]
        for (const p of all) add({ ...p, meta: contents.companion(p.entry.id) ?? undefined })
      }
    } catch (e) {
      if (signal.aborted) late.push(plain(ref))
      else failed.push(`${plain(ref)}: ${plain(e instanceof Error ? e.message : String(e))}`)
    }
  }
  if (plan.size > MOST_FILES) throw new Error(`These are ${count(plan.size, 'file')}, and one call saves at most ${MOST_FILES}. Nothing was saved: take fewer, or single folders in it.`)

  const saved: string[] = []
  const taken: string[] = []
  const jobs = new Set<string>()
  const stop = () => { for (const jobId of jobs) void tools.call('assets_cancel', { jobId }).catch(() => {}) }
  signal.addEventListener('abort', stop)
  const write = async (p: Planned, entry: Entry, name: string, over: boolean) => {
    const jobId = crypto.randomUUID()
    const { collection } = p.found
    const to = [folder, p.folder].filter(Boolean).join('/')
    const place = { jobId, to, name, replace: over, project: workdir }
    jobs.add(jobId)
    try {
      return await (collection.place === 'cloud'
        ? tools.call<'saved' | 'exists'>('mango_cloud_asset_save', { ...place, entry: entry.id, version: entry.version })
        : tools.call<'saved' | 'exists'>('assets_save', { ...place, id: collection.id, path: entry.id }))
    } finally {
      jobs.delete(jobId)
    }
  }
  const waiting = [...plan.values()]
  const worker = async () => {
    for (let p = waiting.shift(); p; p = waiting.shift()) {
      const path = plain(pathOf(folder, p))
      if (signal.aborted) {
        late.push(`${path} (${bytes(p.entry.size)})`)
        continue
      }
      try {
        if (await write(p, p.entry, p.name, replace) === 'exists') taken.push(path)
        else {
          saved.push(`${path} | ${bytes(p.entry.size)}`)
          // One that is there stays: a Unity project knows its files by the ids in its own.
          if (p.meta) await write(p, p.meta, p.name + META, false)
        }
      } catch (e) {
        if (signal.aborted) late.push(`${path} (${bytes(p.entry.size)})`)
        else failed.push(`${path}: ${plain(e instanceof Error ? e.message : String(e))}`)
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
  } finally {
    signal.removeEventListener('abort', stop)
  }

  const block = (title: string, lines: string[]) => (lines.length ? [title, ...lines.sort().slice(0, LINES), ...(lines.length > LINES ? [`and ${lines.length - LINES} more`] : [])] : [])
  const out = [
    ...block('Saved, as paths in the folder this chat works in:', saved),
    ...block('Already there and left as they are ("replace": true overwrites them):', taken),
    ...block('Not saved:', failed),
    ...block('Not finished in the time a call has, and nothing of these was left behind (take fewer at once; the person can save a very large file from the Asset Browser):', late),
    ...notes,
  ]
  return out.join('\n') || 'There was nothing to save.'
}
