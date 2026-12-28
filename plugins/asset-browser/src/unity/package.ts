/**
 * What is in a `.unitypackage`: a gzipped tar with a folder for each asset, named by its GUID, that has `asset` (the bytes; missing
 * for a folder), `asset.meta`, `pathname` (its first line is the path) and sometimes `preview.png`. They may come in any order, so the
 * whole package is read once to list it. Anyone may have made it: nothing in it is trusted.
 */

import { baseOf, numbered, parentOf } from '../data/paths.ts'
import { SourceError } from '../data/source.ts'
import { META } from '../store/companions.ts'
import { damaged, Gunzip, type PackageInput } from './gunzip.ts'
import { legible, safePath } from './names.ts'
import { strings } from './strings.ts'
import { Tar } from './tar.ts'

export type { PackageInput } from './gunzip.ts'

/** Content of the package: which member of the archive it is. */
export interface Part { index: number; size: number }
export interface PackageFile extends Part {
  /** Where it goes, with `/`, and without `Assets/`. No two are the same, whatever their case. */
  path: string
  name: string
  /** Empty at the top. */
  folder: string
  meta: Part | null
  /** The picture Unity made of it, a PNG. */
  picture: Blob | null
  /** What it is called in the package, where that name could not stay: its path when a folder had to change. */
  was?: string
}

export interface PackageListing {
  /** In the order of the archive. */
  files: PackageFile[]
  /** The `.meta` of folders, by the folder's path. */
  folders: Map<string, Part>
  bytes: number
  /** How many names could not stay as they were. */
  changed: number
}

const MOST_FILES = 50_000
const MOST_MEMBERS = 8 * MOST_FILES
const MOST_PATH = 64 * 1024
const MOST_META = 16 * 1024 * 1024
/** Of one picture, and of all of them: the others show as what they are. */
const PICTURE = 512 * 1024
const PICTURES = 48 * 1024 * 1024
const GIB = 1024 ** 3
/** What a package may unpack to: nothing made of files gets a hundred times smaller. */
export const mostBytes = (packed: number) => Math.min(64 * GIB, GIB + packed * 100)

const PNG = [0x89, 0x50, 0x4e, 0x47]
const MEMBER = /^(?:\.\/)?([^/]+)\/(asset|asset\.meta|pathname|preview\.png)$/

interface Raw { asset?: Part; meta?: Part; path?: string; picture?: Blob }

export interface ListOptions {
  signal?: AbortSignal
  progress?: (done: number, total: number) => void
  /** Unpacked bytes it may have. */
  most?: number
}

export const isPackage = (name: string) => /\.unitypackage$/i.test(name)

/** Reads all of it. Rejects, with a sentence to show, when any of it is damaged or missing. */
export async function listPackage(input: PackageInput, { signal, progress, most = mostBytes(input.size) }: ListOptions = {}): Promise<PackageListing> {
  await input.prepare?.({ signal, progress })
  const start = new Uint8Array(await (await input.slice(0, 2, signal)).arrayBuffer())
  if (start[0] !== 0x1f || start[1] !== 0x8b) throw new SourceError('invalid', strings.notPackage)
  // After a download the bytes come at once: nothing more to say about them.
  const tar = new Tar(new Gunzip(input, { signal, progress: input.prepare ? undefined : progress, most }))
  const found = new Map<string, Raw>()
  let pictures = 0
  try {
    for (let m = await tar.next(); m; m = await tar.next()) {
      if (m.index >= MOST_MEMBERS) throw new SourceError('invalid', strings.tooMany)
      const [, guid, part] = MEMBER.exec(m.name) ?? []
      if (!guid || !part) continue
      // Of a link the content is somewhere else, and that is not followed.
      if (m.type !== 'file') throw damaged()
      let raw = found.get(guid)
      if (!raw) found.set(guid, raw = {})
      if (part === 'asset') raw.asset = { index: m.index, size: m.size }
      else if (part === 'asset.meta') {
        if (m.size > MOST_META) throw damaged()
        raw.meta = { index: m.index, size: m.size }
      } else if (part === 'pathname') {
        if (m.size > MOST_PATH) throw damaged()
        raw.path = new TextDecoder().decode(await tar.rest()).split(/[\r\n\0]/, 1)[0]!
      } else if (m.size <= PICTURE && pictures + m.size <= PICTURES) {
        const bytes = await tar.rest()
        if (!PNG.every((b, i) => bytes[i] === b)) continue
        raw.picture = new Blob([bytes], { type: 'image/png' })
        pictures += m.size
      }
    }
  } finally {
    tar.close()
  }
  if (![...found.values()].some(r => r.path !== undefined || r.asset)) throw new SourceError('invalid', strings.notPackage)
  return arrange(found)
}

function arrange(found: Map<string, Raw>): PackageListing {
  /** One spelling for each folder: elsewhere `Props` and `props` are the same. */
  const spelled = new Map<string, string>()
  const folderOf = (path: string | null): string => {
    if (path === null) return ''
    const known = spelled.get(path.toLowerCase())
    if (known !== undefined) return known
    const above = folderOf(parentOf(path))
    const own = above ? `${above}/${baseOf(path)}` : baseOf(path)
    spelled.set(path.toLowerCase(), own)
    return own
  }

  const files: PackageFile[] = []
  const metas: [string, Part][] = []
  let changed = 0
  for (const [guid, raw] of found) {
    // Without a name it is still there: it gets its id for one, so that nothing is left out silently.
    const { path, changed: other } = safePath(raw.path?.trim() || (raw.asset ? guid : ''))
    if (!raw.asset) {
      if (path && raw.meta) metas.push([path, raw.meta])
      continue
    }
    const whole = path || safePath(guid).path
    if (other || !raw.path?.trim()) changed++
    const folder = folderOf(parentOf(whole))
    const name = baseOf(whole)
    const before = other && raw.path ? raw.path.trim().replaceAll('\\', '/').replace(/^assets\//i, '') : ''
    const was = legible(before && (baseOf(before) !== name ? baseOf(before) : before))
    files.push({ path: whole, name, folder, ...raw.asset, meta: raw.meta ?? null, picture: raw.picture ?? null, ...(was ? { was } : {}) })
  }
  if (files.length > MOST_FILES) throw new SourceError('invalid', strings.tooMany)
  files.sort((a, b) => a.index - b.index)

  const used = new Set<string>()
  const next = new Map<string, number>()
  const free = (f: PackageFile, name: string) => {
    const path = `${f.folder}/${name}`.toLowerCase()
    return !used.has(path) && !(f.meta && used.has(path + META)) && !spelled.has(path.replace(/^\//, ''))
  }
  let bytes = 0
  for (const f of files) {
    const first = f.name
    if (!free(f, first)) {
      const key = `${f.folder}/${first}`.toLowerCase()
      let n = next.get(key) ?? 2
      while (!free(f, numbered(first, n))) n++
      next.set(key, n + 1)
      f.name = numbered(first, n)
      f.was ??= first
      changed++
    }
    f.path = f.folder ? `${f.folder}/${f.name}` : f.name
    used.add(`${f.folder}/${f.name}`.toLowerCase())
    if (f.meta) used.add(`${f.folder}/${f.name}${META}`.toLowerCase())
    bytes += f.size
  }

  const folders = new Map<string, Part>()
  for (const [path, meta] of metas) {
    const own = spelled.get(path.toLowerCase())
    if (own && !folders.has(own) && !used.has(`/${own}${META}`.toLowerCase()) && !used.has(`${own}${META}`.toLowerCase())) folders.set(own, meta)
  }
  return { files, folders, bytes, changed }
}
